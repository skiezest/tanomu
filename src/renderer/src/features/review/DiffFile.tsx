import { Fragment, memo, type ReactNode } from 'react'
import { Check, ChevronRight, FileWarning, MessageSquare, Plus } from '@/ds/icons'
import type { DiffNote, FileGuide } from '@shared/diff-guide'
import type { ChangedFile, DiffHunk, DiffLine } from '@shared/review'
import type { ID, ReviewComment } from '@shared/types'
import { STATUS_LETTERS } from '@shared/diff-parse'
import { Button, Spinner, cx } from '@/ds'
import { CommentCard, CommentDraft } from './CommentCard'
import { DiffNoteCard, FileSummary } from './DiffNotes'
import type { Placement } from './comments'
import { DiffCode, hunkTokens } from './DiffCode'
import type { Token } from './highlight'
import { lineKey, splitRows } from './diffChanges'
import { cursorRange, spotOf, type LineCursor, type Spot } from './lineCursor'
import { focusLine, setViewed, toggleFold } from './reviewActions'
import { useReview, type Draft, type LoadedFile, type Selecting } from './reviewStore'
import type { ViewedState } from './viewed'
import { hunkWordSpans, type Span } from './wordDiff'

type Side = ReviewComment['side']

/** Where a line can be commented on: deletions on the old side, everything else on the new. */
export const commentSpot = spotOf

interface Range {
  side: Side
  start: number
  end: number
}

interface DiffFileProps {
  taskId: ID
  file: ChangedFile
  loaded?: LoadedFile
  layout: 'unified' | 'split'
  folded: boolean
  viewed: ViewedState
  /** The hunk n/p is on in this file, if it's here. */
  cursorHunk?: number
  selected: boolean
  comments: ReviewComment[]
  /** The agent's guide to this file, and its notes on the lines (absent when notes are hidden). */
  fileGuide?: FileGuide
  notes?: DiffNote[]
  placements: Map<string, Placement>
  /** The agent's answer to each comment. */
  replies: Map<string, string>
  draft?: Draft
  selecting?: Selecting
  /** The focused line, when it is in this file. */
  lineCursor?: LineCursor
  onLoadLarge: () => void
}

/** One file of the review: a sticky header, then its hunks with comments under the lines they're about. */
export const DiffFile = memo(function DiffFile(props: DiffFileProps) {
  const { file, loaded, folded, comments, placements, selected, viewed } = props
  const open = comments.filter((c) => c.state !== 'resolved').length
  const slash = file.path.lastIndexOf('/')
  const outdated = comments.filter((c) => placements.has(c.id) && !placements.get(c.id)?.at && c.state !== 'resolved')

  return (
    <section className={cx('diff-file', selected && 'diff-file--selected', viewed === 'viewed' && 'diff-file--viewed', props.fileGuide?.weight && `diff-file--${props.fileGuide.weight}`)} data-file={file.path}>
      <header className="diff-file__head">
        <button type="button" className="diff-file__fold" onClick={() => toggleFold(file.path)} aria-expanded={!folded} aria-label={folded ? 'Expand file' : 'Collapse file'}>
          <ChevronRight size={14} className={cx('diff-file__chevron', !folded && 'diff-file__chevron--open')} />
        </button>
        <span className={cx('diff-file__status', `diff-file__status--${file.status}`)} title={file.status}>
          {STATUS_LETTERS[file.status]}
        </span>
        <span className="diff-file__path">
          {file.oldPath && <span className="diff-file__old">{file.oldPath} → </span>}
          {slash !== -1 && <span className="diff-file__dir">{file.path.slice(0, slash + 1)}</span>}
          <span className="diff-file__name">{file.path.slice(slash + 1)}</span>
        </span>
        {file.generated && <span className="diff-file__tag">Generated</span>}
        {open > 0 && (
          <span className="diff-file__comments" title={`${open} open ${open === 1 ? 'comment' : 'comments'}`}>
            <MessageSquare size={12} />
            {open}
          </span>
        )}
        <Counts additions={file.additions} deletions={file.deletions} />
        {loaded?.loading && loaded.diff && <Spinner size={12} />}
        <button
          type="button"
          className="diff-viewed"
          aria-pressed={viewed === 'viewed'}
          title={viewed === 'changed' ? 'Changed since you viewed it' : 'Mark as viewed (v)'}
          onClick={() => setViewed([file.path], viewed !== 'viewed')}
        >
          <span className="diff-viewed__box">{viewed === 'viewed' && <Check size={10} />}</span>
          {viewed === 'changed' ? 'Changed' : 'Viewed'}
        </button>
      </header>
      {props.fileGuide && <FileSummary guide={props.fileGuide} />}
      {!folded && (
        <div className="diff-file__body">
          {strayNotes(props).map((note, i) => (
            <DiffNoteCard key={`stray:${i}`} note={note} stray />
          ))}
          {outdated.map((comment) => (
            <CommentCard key={comment.id} taskId={props.taskId} comment={comment} reply={props.replies.get(comment.id)} outdated />
          ))}
          <FileBody {...props} />
        </div>
      )}
    </section>
  )
})

export function Counts({ additions, deletions }: { additions: number; deletions: number }) {
  return (
    <span className="diff-counts">
      <span className="diff-counts__add">+{additions.toLocaleString('en-US')}</span>
      <span className="diff-counts__del">−{deletions.toLocaleString('en-US')}</span>
    </span>
  )
}

function FileBody(props: DiffFileProps) {
  const { file, loaded } = props
  if (file.binary) return <Notice>Binary file · not shown</Notice>
  if (!loaded?.diff) {
    if (loaded?.error) return <Notice icon={<FileWarning size={14} />}>Couldn’t read this diff: {loaded.error}</Notice>
    if (file.large && !loaded?.loading) {
      return (
        <Notice>
          Large diff · {(file.additions + file.deletions).toLocaleString('en-US')} lines
          <Button size="sm" variant="secondary" onClick={props.onLoadLarge}>
            Load diff
          </Button>
        </Notice>
      )
    }
    return <div className="diff-file__loading" aria-busy />
  }
  if (loaded.diff.tooLarge) {
    return (
      <Notice>
        This diff is too large to show at once
        <Button size="sm" variant="secondary" onClick={props.onLoadLarge}>
          Load anyway
        </Button>
      </Notice>
    )
  }
  if (!loaded.diff.hunks.length) return <Notice>{file.status === 'renamed' ? 'Renamed without changes' : 'No line changes (mode or whitespace)'}</Notice>
  return (
    <div className={cx('diff-table', `diff-table--${props.layout}`)}>
      {loaded.diff.hunks.map((hunk, index) => (
        <Hunk key={index} index={index} hunk={hunk} {...props} />
      ))}
    </div>
  )
}

const Notice = ({ children, icon }: { children: ReactNode; icon?: ReactNode }) => (
  <div className="diff-file__notice">
    {icon}
    {children}
  </div>
)

function Hunk({ hunk, index, ...props }: DiffFileProps & { hunk: DiffHunk; index: number }) {
  const { file, loaded, layout, comments, placements, draft, selecting } = props
  const tokens = hunkTokens(hunk, file.path)
  const words = hunkWordSpans(hunk)
  const range = activeRange(file.path, draft, selecting)
  const focus = props.lineCursor && { ...cursorRange(props.lineCursor), end: props.lineCursor.no }
  const fresh = loaded?.fresh
  const generation = loaded?.generation ?? 0
  const rowState = (spot: Spot) =>
    cx(
      inRange(range, spot) && 'diff-row--selected',
      !range && focus && focus.side === spot.side && spot.no >= focus.startLine && spot.no <= focus.endLine && 'diff-row--focus',
      !range && focus?.side === spot.side && focus.end === spot.no && 'diff-row--focus-end',
    )

  // Comments (and a new comment's box) go under the last line of their range.
  const under = (side: Side, no: number | undefined) => {
    if (no === undefined) return null
    const here = comments.filter((c) => {
      const at = placements.get(c.id)?.at
      return c.side === side && at?.endLine === no
    })
    const drafting = draft && draft.path === file.path && draft.side === side && draft.endLine === no
    const notes = props.notes?.filter((n) => n.side === side && (n.endLine ?? n.line) === no) ?? []
    if (!here.length && !drafting && !notes.length) return null
    return (
      <div className="diff-comments">
        {notes.map((note, i) => (
          <DiffNoteCard key={`note:${i}`} note={note} />
        ))}
        {here.map((comment) =>
          drafting && draft.commentId === comment.id ? null : <CommentCard key={comment.id} taskId={props.taskId} comment={comment} reply={props.replies.get(comment.id)} />,
        )}
        {drafting && <CommentDraft />}
      </div>
    )
  }

  const header = (
    <div className={cx('diff-hunk', props.cursorHunk === index && 'diff-hunk--cursor')} data-hunk={`${file.path}#${index}`}>
      <span className="diff-hunk__range">
        @@ −{hunk.oldStart},{hunk.oldLines} +{hunk.newStart},{hunk.newLines} @@
      </span>
      {hunk.section && <span className="diff-hunk__section">{hunk.section}</span>}
    </div>
  )

  if (layout === 'split') {
    return (
      <>
        {header}
        {splitRows(hunk).map((row, i) => {
          const isFresh = [row.left, row.right].some((l) => l && l.kind !== 'context' && fresh?.has(lineKey(l)))
          return (
            <Fragment key={`${i}:${isFresh ? generation : 0}`}>
              <div className={cx('diff-split', isFresh && 'diff-row--fresh')}>
                <Cell line={row.left} side="left" tokens={row.left && tokens.get(row.left)} span={row.left && words.get(row.left)} path={file.path} rowState={rowState} />
                <Cell line={row.right} side="right" tokens={row.right && tokens.get(row.right)} span={row.right && words.get(row.right)} path={file.path} rowState={rowState} />
              </div>
              {row.left?.kind === 'del' && under('old', row.left.oldNo)}
              {row.right && row.right.kind !== 'del' && under('new', row.right.newNo)}
            </Fragment>
          )
        })}
      </>
    )
  }

  return (
    <>
      {header}
      {hunk.lines.map((line, i) => {
        const isFresh = line.kind !== 'context' && !!fresh?.has(lineKey(line))
        const spot = commentSpot(line)
        return (
          <Fragment key={`${i}:${isFresh ? generation : 0}`}>
            <div
              className={cx('diff-row', `diff-row--${line.kind}`, rowState(spot), isFresh && 'diff-row--fresh')}
              data-line={spot.no}
              data-side={spot.side}
              data-path={file.path}
              data-text={line.text.slice(0, 120)}
              onPointerEnter={() => extendSelection(file.path, spot)}
              onClick={() => clickLine(file.path, spot)}
            >
              <LineNumber path={file.path} spot={spot} shown={line.oldNo} />
              <LineNumber path={file.path} spot={spot} shown={line.newNo} />
              <Sign kind={line.kind} path={file.path} spot={spot} />
              <DiffCode tokens={tokens.get(line)} text={line.text} span={words.get(line)} />
              {line.noNewline && <span className="diff-eof" title="No newline at end of file">⏎̸</span>}
            </div>
            {under(spot.side, spot.no)}
          </Fragment>
        )
      })}
    </>
  )
}

function Cell({ line, side, tokens, span, path, rowState }: { line?: DiffLine; side: 'left' | 'right'; tokens?: Token[]; span?: Span; path: string; rowState: (spot: Spot) => string }) {
  if (!line) return <div className={cx('diff-cell', `diff-cell--${side}`, 'diff-cell--empty')} />
  const spot = commentSpot(line)
  const kind = side === 'left' && line.kind === 'context' ? 'context' : line.kind
  return (
    <div
      className={cx('diff-cell', `diff-cell--${side}`, `diff-row--${kind}`, rowState(spot))}
      data-line={spot.no}
      data-side={spot.side}
      data-path={path}
      data-text={line.text.slice(0, 120)}
      onPointerEnter={() => extendSelection(path, spot)}
      onClick={() => clickLine(path, spot)}
    >
      <LineNumber path={path} spot={spot} shown={side === 'left' ? line.oldNo : line.newNo} />
      <Sign kind={line.kind} path={path} spot={spot} />
      <DiffCode tokens={tokens} text={line.text} span={span} />
    </div>
  )
}

/**
 * Starts a comment from the gutter: press for one line, drag across lines for a
 * range (DiffPane opens the box where the pointer is let go), shift-click to
 * grow the open box's range.
 */
function startComment(event: React.PointerEvent, path: string, spot: Spot) {
  if (event.button !== 0) return
  event.preventDefault()
  const { draft } = useReview.getState()
  if (event.shiftKey && draft && draft.path === path && draft.side === spot.side && !draft.commentId) {
    useReview.setState({ draft: { ...draft, startLine: Math.min(draft.startLine, spot.no), endLine: Math.max(draft.endLine, spot.no) } })
    return
  }
  useReview.setState({ selecting: { path, side: spot.side, anchorLine: spot.no, line: spot.no } })
}

/** A line number that starts a comment, like the + beside the code. */
function LineNumber({ path, spot, shown }: { path: string; spot: Spot; shown?: number }) {
  return (
    <button type="button" tabIndex={-1} className="diff-no" aria-label={shown === undefined ? undefined : `Comment on line ${shown}`} onPointerDown={(event) => startComment(event, path, spot)}>
      {shown}
    </button>
  )
}

/** The +/− column, and the + that shows over it on the line under the pointer (or the focused line) to start a comment there. */
function Sign({ kind, path, spot }: { kind: DiffLine['kind']; path: string; spot: Spot }) {
  return (
    <span className="diff-sign">
      <span className="diff-sign__mark" aria-hidden>
        {kind === 'add' ? '+' : kind === 'del' ? '−' : ''}
      </span>
      <button type="button" tabIndex={-1} className="diff-add" aria-label={`Comment on line ${spot.no}${spot.side === 'old' ? ' (removed)' : ''}`} onPointerDown={(event) => startComment(event, path, spot)}>
        <Plus size={12} />
      </button>
    </span>
  )
}

/** A click on a line's code focuses it, unless it ended a text selection. */
function clickLine(path: string, spot: Spot) {
  if (useReview.getState().selecting) return
  const selection = window.getSelection()
  if (selection && !selection.isCollapsed) return
  focusLine(path, spot)
}

function extendSelection(path: string, spot: { side: Side; no: number }) {
  const { selecting } = useReview.getState()
  if (selecting && selecting.path === path && selecting.side === spot.side && selecting.line !== spot.no) useReview.setState({ selecting: { ...selecting, line: spot.no } })
}

/** The lines highlighted as the subject of a comment: the drag in progress, else the open draft. */
function activeRange(path: string, draft?: Draft, selecting?: Selecting): Range | undefined {
  if (selecting?.path === path) return { side: selecting.side, start: Math.min(selecting.anchorLine, selecting.line), end: Math.max(selecting.anchorLine, selecting.line) }
  if (draft?.path === path) return { side: draft.side, start: draft.startLine, end: draft.endLine }
  return undefined
}

const inRange = (range: Range | undefined, spot: { side: Side; no: number }) => !!range && range.side === spot.side && spot.no >= range.start && spot.no <= range.end

/** Notes whose line isn't in the diff (the agent named a line outside the hunks): shown at the top of the file. */
function strayNotes({ notes, loaded }: DiffFileProps): DiffNote[] {
  if (!notes?.length || !loaded?.diff) return []
  const shown = new Set<string>()
  for (const hunk of loaded.diff.hunks) {
    for (const line of hunk.lines) {
      const spot = commentSpot(line)
      shown.add(`${spot.side}:${spot.no}`)
    }
  }
  return notes.filter((n) => !shown.has(`${n.side}:${n.endLine ?? n.line}`))
}

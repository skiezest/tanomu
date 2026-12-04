import { memo, useMemo, useRef, useState } from 'react'
import { Check, ChevronRight, ListChecks, MessageSquare } from '@/ds/icons'
import type { ChangedFile } from '@shared/review'
import type { DiffGuide, FileGuide } from '@shared/diff-guide'
import type { ReviewComment } from '@shared/types'
import { STATUS_LETTERS } from '@shared/diff-parse'
import { IconButton, Menu, closePeek, cx } from '@/ds'
import { Counts } from './DiffFile'
import { REVIEW_FILES_PANE, selectFile, setViewed } from './reviewActions'
import { useReview } from './reviewStore'
import { fileTree, visibleRows, type FolderNode } from './fileTree'
import { fileGroups, viewedState, type ViewedState } from './viewed'

/**
 * The left rail: the changed files as a folder tree with how far through them
 * you are; the comments sit under their lines (] jumps to the next, and each
 * file shows how many it has). Folders fold away and can be
 * marked viewed whole; j/k moves through files, v marks one viewed, and the
 * list button clears a whole kind of file at once.
 */
export const ReviewFileList = memo(function ReviewFileList({ comments, guide }: { comments: ReviewComment[]; guide?: DiffGuide }) {
  const changes = useReview((s) => s.changes)
  const selectedPath = useReview((s) => s.selectedPath)
  const files = useReview((s) => s.files)
  const viewed = useReview((s) => s.viewed)
  const [menuOpen, setMenuOpen] = useState(false)
  const menuAnchor = useRef<HTMLButtonElement>(null)
  const closed = useReview((s) => s.closedFolders)
  const groups = useMemo(() => fileGroups(changes?.files ?? []), [changes])
  const tree = useMemo(() => fileTree(changes?.files ?? []), [changes])
  if (!changes) return <nav className="review-files" aria-busy />

  const total = changes.files.length
  const done = changes.files.filter((f) => viewedState(f, viewed) === 'viewed').length
  const totals = changes.files.reduce((sum, f) => ({ add: sum.add + f.additions, del: sum.del + f.deletions }), { add: 0, del: 0 })
  const order = new Map(changes.files.map((f, i) => [f.path, i]))
  const groupDone = (paths: string[]) => paths.every((path) => viewedState(changes.files[order.get(path)!], viewed) === 'viewed')

  return (
    <nav className="review-files" aria-label="Changed files">
      <div className="review-files__head">
        <span>
          {done} of {total} viewed
        </span>
        <span className="review-files__head-end">
          <Counts additions={totals.add} deletions={totals.del} />
          <IconButton ref={menuAnchor} size="sm" icon={<ListChecks />} label="Mark a kind of file viewed" onClick={() => setMenuOpen(true)} />
        </span>
      </div>
      <div className="review-progress" role="progressbar" aria-label="Files viewed" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}>
        <div className="review-progress__fill" style={{ transform: `scaleX(${total ? done / total : 0})` }} />
      </div>
      <Menu
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        anchor={menuAnchor}
        placement="bottom-start"
        multiple
        searchable={false}
        items={groups.map((g) => ({ value: g.id, label: g.label, hint: String(g.paths.length) }))}
        selected={groups.filter((g) => groupDone(g.paths)).map((g) => g.id)}
        onSelect={(id) => {
          const group = groups.find((g) => g.id === id)
          if (group) setViewed(group.paths, !groupDone(group.paths))
        }}
      />

      <ul className="review-files__list review-tree">
        {visibleRows(tree, closed).map((node) =>
          node.kind === 'folder' ? (
            <FolderRow key={`d:${node.path}`} folder={node} open={!closed[node.path]} viewed={node.files.filter((f) => viewedState(f, viewed) === 'viewed').length} />
          ) : (
            <FileRow
              key={node.file.path}
              file={node.file}
              depth={node.depth}
              selected={selectedPath === node.file.path}
              state={viewedState(node.file, viewed)}
              comments={comments.filter((c) => c.path === node.file.path && c.state !== 'resolved').length}
              generation={files[node.file.path]?.generation ?? 0}
              guide={guide?.files.find((f) => f.path === node.file.path)}
            />
          ),
        )}
      </ul>
    </nav>
  )
})

const indent = (depth: number) => ({ paddingLeft: `calc(var(--space-4) + ${Math.min(depth, 6) * 10}px)` })

/** A folder: click to fold it, tick to mark everything in it viewed. */
function FolderRow({ folder, open, viewed }: { folder: FolderNode<ChangedFile>; open: boolean; viewed: number }) {
  const total = folder.files.length
  const done = viewed === total
  return (
    <li className="review-files__item">
      <button
        type="button"
        className={cx('review-files__row', 'review-tree__folder', done && 'review-files__row--viewed')}
        style={indent(folder.depth)}
        aria-expanded={open}
        title={folder.path}
        onClick={() => useReview.setState((s) => ({ closedFolders: { ...s.closedFolders, [folder.path]: open } }))}
      >
        <ChevronRight size={12} className={cx('review-tree__twisty', open && 'review-tree__twisty--open')} />
        <span className="review-tree__label">{folder.name}</span>
        <span className="review-tree__count">{viewed > 0 && !done ? `${viewed}/${total}` : total}</span>
      </button>
      <button
        type="button"
        className="review-files__check"
        aria-pressed={done}
        aria-label={done ? `Mark ${folder.path} not viewed` : `Mark everything in ${folder.path} viewed`}
        onClick={() => setViewed(folder.files.map((f) => f.path), !done)}
      >
        {done && <Check size={10} />}
      </button>
    </li>
  )
}

function FileRow({ file, depth, selected, state, comments, generation, guide }: { file: ChangedFile; depth: number; selected: boolean; state: ViewedState; comments: number; generation: number; guide?: FileGuide }) {
  return (
    <li className="review-files__item">
      <button
        type="button"
        className={cx('review-files__row', selected && 'review-files__row--selected', state === 'viewed' && 'review-files__row--viewed', guide?.weight && `review-files__row--${guide.weight}`)}
        style={indent(depth)}
        onClick={() => (selectFile(file.path), closePeek(REVIEW_FILES_PANE))}
        title={[file.oldPath ? `${file.oldPath} → ${file.path}` : file.path, guide?.summary].filter(Boolean).join('\n')}
      >
        <span className={cx('review-files__status', `diff-file__status--${file.status}`)}>{STATUS_LETTERS[file.status]}</span>
        <span className="review-files__name">
          <span className="review-files__base">{file.path.slice(file.path.lastIndexOf('/') + 1)}</span>
        </span>
        {guide?.weight === 'key' && <span className="review-files__key" title="Read closely" />}
        {comments > 0 && (
          <span className="review-files__comments">
            <MessageSquare size={11} />
            {comments}
          </span>
        )}
        {state === 'changed' && <span className="review-files__changed">Changed</span>}
        {state !== 'changed' && <Counts additions={file.additions} deletions={file.deletions} />}
        {/* Re-keyed on each live change so the dot pulses once. */}
        {generation > 0 && <span key={generation} className="review-files__fresh" aria-label="Changed just now" />}
      </button>
      <button
        type="button"
        className="review-files__check"
        aria-pressed={state === 'viewed'}
        aria-label={state === 'viewed' ? `Mark ${file.path} not viewed` : `Mark ${file.path} viewed`}
        onClick={() => setViewed([file.path], state !== 'viewed')}
      >
        {state === 'viewed' && <Check size={10} />}
      </button>
    </li>
  )
}


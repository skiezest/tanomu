import { useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Check, ChevronRight, NotebookPen, X } from '@/ds/icons'
import type { ID } from '@shared/types'
import { diffStats, foldDiff, lineDiff, type DiffRow } from '@shared/note-proposal'
import { Button, cx, ease } from '@/ds'
import { useScop } from '@/state/store'
import { ActivityRow, Name } from './ThreadEntries'
import { acceptProposal, dismissProposal, nextProposal, type ProposalEntry } from './proposals'
import { authorName } from './threadModel'
import { Time } from './ThreadParts'
import './NoteProposal.css'

/**
 * An agent's proposed note update in the thread: what it learned, the change as
 * a compact diff, and Accept (Y) / Dismiss (N). Once decided it folds to one row.
 */
export function NoteProposalEntry({ entry, taskId }: { entry: ProposalEntry; taskId: ID }) {
  const [open, setOpen] = useState(false)
  const keyed = useScop((s) => nextProposal(s.tasks.find((t) => t.id === taskId))?.id === entry.id)

  if (entry.state !== 'pending') {
    return (
      <div className="note-proposal-done">
        <ActivityRow icon={entry.state === 'accepted' ? <Check size={12} /> : <X size={12} />} at={entry.createdAt}>
          {entry.state === 'accepted' ? 'Saved' : 'Dismissed'} <Name>{authorName(entry.agent)}</Name>’s update to{' '}
          <NoteLink entry={entry} />
          <button type="button" className="note-proposal-done__toggle" onClick={() => setOpen(!open)} aria-expanded={open}>
            <ChevronRight size={12} className={cx(open && 'is-open')} />
            {open ? 'Hide diff' : 'Diff'}
          </button>
        </ActivityRow>
        <AnimatePresence initial={false}>
          {open && (
            <motion.div
              className="note-proposal-done__diff"
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.18, ease: ease.out }}
            >
              <NoteDiff before={entry.before} after={entry.after} />
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    )
  }

  return <ProposalCard entry={entry} taskId={taskId} keyed={keyed} />
}

/** The open proposal. `keyed` marks the one Y and N act on. */
export function ProposalCard({ entry, taskId, keyed, compact }: { entry: ProposalEntry; taskId: ID; keyed?: boolean; compact?: boolean }) {
  const isNew = !entry.before
  return (
    <article className={cx('note-proposal', compact && 'note-proposal--compact')} aria-label={`Proposed note update: ${entry.path}`}>
      <header className="note-proposal__head">
        <NotebookPen size={14} className="note-proposal__icon" />
        <span className="note-proposal__title">
          {isNew ? 'New note' : 'Update'} <NoteLink entry={entry} />
        </span>
        <Time iso={entry.createdAt} />
      </header>
      <p className="note-proposal__reason">{entry.reason}</p>
      <NoteDiff before={entry.before} after={entry.after} maxRows={compact ? 8 : undefined} />
      <footer className="note-proposal__actions">
        <Button size="sm" variant="primary" icon={<Check />} shortcut={keyed ? 'Y' : undefined} onClick={() => void acceptProposal(taskId, entry.id)}>
          Accept
        </Button>
        <Button size="sm" variant="ghost" shortcut={keyed ? 'N' : undefined} onClick={() => dismissProposal(taskId, entry.id)}>
          Dismiss
        </Button>
        <span className="note-proposal__hint">Nothing changes until you accept.</span>
      </footer>
    </article>
  )
}

/** "Map / note.md", opening the note in its map. */
function NoteLink({ entry }: { entry: ProposalEntry }) {
  const exists = useScop((s) => s.projects.some((p) => p.maps.some((m) => m.id === entry.mapId)))
  const open = () => useScop.getState().navigate({ kind: 'maps', mapId: entry.mapId, path: entry.path })
  return (
    <button type="button" className="note-proposal__note" onClick={open} disabled={!exists || (!entry.before && entry.state !== 'accepted')}>
      <span className="note-proposal__map">{entry.mapName}</span>
      <span className="note-proposal__sep">/</span>
      {entry.path}
    </button>
  )
}

/** A monochrome line diff: removed lines struck and dim, added lines bright, unchanged runs folded. */
export function NoteDiff({ before, after, maxRows }: { before: string; after: string; maxRows?: number }) {
  const { rows, stats } = useMemo(() => {
    const lines = lineDiff(before, after)
    return { rows: foldDiff(lines, 2), stats: diffStats(lines) }
  }, [before, after])
  const shown = maxRows && rows.length > maxRows ? rows.slice(0, maxRows) : rows
  const hidden = rows.length - shown.length

  return (
    <div className="note-diff" role="table" aria-label={`${stats.added} lines added, ${stats.removed} removed`}>
      <div className="note-diff__stats">
        {stats.added > 0 && <span>+{stats.added}</span>}
        {stats.removed > 0 && <span>−{stats.removed}</span>}
      </div>
      <div className="note-diff__body">
        {shown.map((row, index) => (
          <DiffRowView key={index} row={row} />
        ))}
        {hidden > 0 && <div className="note-diff__more">{hidden} more lines</div>}
      </div>
    </div>
  )
}

function DiffRowView({ row }: { row: DiffRow }) {
  if (row.op === 'skip') return <div className="note-diff__skip">⋯ {row.count} unchanged {row.count === 1 ? 'line' : 'lines'}</div>
  const sign = row.op === 'add' ? '+' : row.op === 'del' ? '−' : ' '
  return (
    <div className="note-diff__row" data-op={row.op} role="row">
      <span className="note-diff__sign" aria-hidden>
        {sign}
      </span>
      <span className="note-diff__text">{row.text || ' '}</span>
    </div>
  )
}

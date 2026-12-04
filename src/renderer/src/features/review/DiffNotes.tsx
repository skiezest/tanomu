import { AlertTriangle, Eye, HelpCircle, Lightbulb, Sparkles } from '@/ds/icons'
import type { DiffNote, FileGuide, NoteKind } from '@shared/diff-guide'
import { cx } from '@/ds'
import { Markdown } from '@/features/board/Markdown'

const KIND: Record<NoteKind, { label: string; icon: typeof Lightbulb }> = {
  explain: { label: 'Explained', icon: Lightbulb },
  why: { label: 'Why', icon: HelpCircle },
  risk: { label: 'Risk', icon: AlertTriangle },
  check: { label: 'Check', icon: Eye },
}

const range = (note: DiffNote) => (note.endLine ? `Lines ${note.line}–${note.endLine}` : `Line ${note.line}`)

/** The agent's note on a line of the diff: drawn between the lines like a comment, but quieter and coloured by what it is. */
export function DiffNoteCard({ note, stray }: { note: DiffNote; stray?: boolean }) {
  const { label, icon: Icon } = KIND[note.kind]
  return (
    <aside className={cx('diff-note', `diff-note--${note.kind}`)}>
      <Icon size={13} className="diff-note__icon" />
      <div className="diff-note__body">
        <div className="diff-note__head">
          <span className="diff-note__kind">{label}</span>
          {note.title && <span className="diff-note__title">{note.title}</span>}
          {stray && <span className="diff-note__where">{range(note)}</span>}
        </div>
        <Markdown text={note.text} className="diff-note__text" />
      </div>
    </aside>
  )
}

const WEIGHT: Record<NonNullable<FileGuide['weight']>, string | undefined> = { key: 'Read closely', normal: undefined, skim: 'Skim' }

/** What the agent says this file's change does, under its header. */
export function FileSummary({ guide }: { guide: FileGuide }) {
  const weight = guide.weight && WEIGHT[guide.weight]
  return (
    <div className={cx('diff-summary', guide.weight && `diff-summary--${guide.weight}`)}>
      <Sparkles size={12} className="diff-summary__icon" />
      <span className="diff-summary__text">{guide.summary}</span>
      {weight && <span className="diff-summary__weight">{weight}</span>}
    </div>
  )
}

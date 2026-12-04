import { useMemo, useState } from 'react'
import { Check, ChevronRight, Circle, FileText } from '@/ds/icons'
import type { Project, Task } from '@shared/types'
import { bridge } from '@/bridge'
import { cx } from '@/ds'
import { noteTitle, useProjectFiles } from '@/features/maps'
import { useScop } from '@/state/store'
import { buildContext, type ContextFile, type ContextMap, type ContextNote } from './contextModel'
import { Collapse } from './ThreadParts'
import { timeAgo } from './time'
import './TaskContext.css'

/** Unread notes shown before the rest fold behind "N more". */
const UNREAD_SHOWN = 4

/**
 * Context: the notes linked to the task, each marked read or not read by its
 * agents, and the other files they opened (folded). Quiet by design; it only
 * shows once there's something to show.
 */
export function TaskContext({ task, project }: { task: Task; project: Project }) {
  const linked = useMemo(() => project.maps.filter((m) => task.mapIds.includes(m.id)), [project.maps, task.mapIds])
  const files = useProjectFiles(linked)
  const { maps, files: other } = useMemo(() => buildContext(task, project, files), [task, project, files])
  const ran = !!task.agent.startedAt || (task.reads?.length ?? 0) > 0

  const notes = maps.flatMap((m) => m.notes)
  if (notes.length === 0 && other.length === 0) return null
  const read = notes.filter((n) => n.readAt).length

  return (
    <section className="task-context" aria-label="Context">
      <h2 className="task-context__title">
        Context
        {notes.length > 0 && ran && (
          <span className="task-context__count">
            {read} of {notes.length} {notes.length === 1 ? 'note' : 'notes'} read
          </span>
        )}
      </h2>
      {maps.map((entry) => (
        <MapNotes key={entry.map.id} entry={entry} ran={ran} titles={files[entry.map.id]} />
      ))}
      {other.length > 0 && <OtherFiles files={other} />}
    </section>
  )
}

function MapNotes({ entry, ran, titles }: { entry: ContextMap; ran: boolean; titles?: { path: string; content: string }[] }) {
  const [all, setAll] = useState(false)
  const read = entry.notes.filter((n) => n.readAt).sort((a, b) => b.readAt!.localeCompare(a.readAt!))
  const unread = entry.notes.filter((n) => !n.readAt)
  const shownUnread = all ? unread : unread.slice(0, Math.max(0, UNREAD_SHOWN - Math.min(read.length, UNREAD_SHOWN)))
  const more = unread.length - shownUnread.length
  const title = (note: ContextNote) => {
    const file = titles?.find((f) => f.path === note.path)
    return file ? noteTitle(file) : note.path
  }

  return (
    <div className="task-context__group">
      <div className="task-context__map">{entry.map.name}</div>
      {entry.notes.length === 0 && <div className="task-context__empty">No notes yet</div>}
      <ul className="task-context__list">
        {[...read, ...shownUnread].map((note) => (
          <li key={note.path}>
            <button
              type="button"
              className={cx('task-context__note', note.readAt && 'is-read')}
              onClick={() => useScop.getState().navigate({ kind: 'maps', mapId: note.mapId, path: note.path })}
              title={note.path}
            >
              <span className="task-context__mark" aria-hidden>
                {note.readAt ? <Check size={11} /> : <Circle size={7} />}
              </span>
              <span className="task-context__name">{title(note)}</span>
              <span className="task-context__state">{note.readAt ? `read ${timeAgo(note.readAt)}` : ran ? 'not read' : 'linked'}</span>
            </button>
          </li>
        ))}
      </ul>
      {more > 0 && (
        <button type="button" className="task-context__more" onClick={() => setAll(true)}>
          {more} more {ran ? 'not read' : 'linked'}
        </button>
      )}
    </div>
  )
}

function OtherFiles({ files }: { files: ContextFile[] }) {
  const [open, setOpen] = useState(false)
  const canReveal = bridge.platform === 'electron'
  return (
    <div className="task-context__group">
      <button type="button" className="task-context__toggle" onClick={() => setOpen(!open)} aria-expanded={open}>
        <ChevronRight size={12} className={cx('task-context__chevron', open && 'is-open')} />
        {files.length} other {files.length === 1 ? 'file' : 'files'} read
      </button>
      <Collapse open={open}>
        <ul className="task-context__list task-context__files">
          {files.map((file) => (
            <li key={file.path}>
              <button
                type="button"
                className="task-context__file"
                disabled={!canReveal || file.path.startsWith('skill:')}
                onClick={() => void bridge.files.reveal(file.path)}
                title={file.path}
              >
                <FileText size={12} className="task-context__file-icon" />
                <span className="task-context__path">{file.label}</span>
                <span className="task-context__state">{timeAgo(file.at)}</span>
              </button>
            </li>
          ))}
        </ul>
      </Collapse>
    </div>
  )
}

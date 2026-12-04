import { useMemo } from 'react'
import { Eye } from '@/ds/icons'
import type { ID, Task } from '@shared/types'
import { taskKey, useScop } from '@/state/store'
import './NoteReaders.css'

const LIMIT = 5

/** "Read by": the tasks whose agents opened this note, most recent first. Hidden until one has. */
export function NoteReaders({ mapId, path }: { mapId: ID; path: string }) {
  const tasks = useScop((s) => s.tasks)
  const projects = useScop((s) => s.projects)
  const readers = useMemo(() => readersOf(tasks, mapId, path), [tasks, mapId, path])
  if (readers.length === 0) return null

  return (
    <section className="maps-readers" aria-label="Read by agents">
      <h2 className="maps-readers__title">
        <Eye />
        Read by agents
        <span className="maps-readers__count">{readers.length}</span>
      </h2>
      <ul className="maps-readers__list">
        {readers.map(({ task, at }) => {
          const project = projects.find((p) => p.id === task.projectId)
          return (
            <li key={task.id}>
              <button type="button" className="maps-readers__item" onClick={() => useScop.getState().navigate({ kind: 'task', taskId: task.id })}>
                <span className="maps-readers__key">{project ? taskKey(project, task) : ''}</span>
                <span className="maps-readers__name">{task.title || 'Untitled task'}</span>
                <time className="maps-readers__time" dateTime={at}>
                  {ago(at)}
                </time>
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/** Tasks whose agents read a note, most recent first. */
export function readersOf(tasks: readonly Task[], mapId: ID, path: string, limit = LIMIT): { task: Task; at: string }[] {
  const readers: { task: Task; at: string }[] = []
  for (const task of tasks) {
    const read = task.reads?.findLast((r) => r.note?.mapId === mapId && r.note.path === path)
    if (read) readers.push({ task, at: read.at })
  }
  return readers.sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit)
}

function ago(iso: string): string {
  const minutes = Math.round((Date.now() - Date.parse(iso)) / 60_000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.round(minutes / 60)
  return hours < 24 ? `${hours}h ago` : `${Math.round(hours / 24)}d ago`
}

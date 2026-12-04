import type { ContextRead, ID, MapFile, MindMap, Project, Task } from '@shared/types'

/**
 * What a task's agents had to go on and what they actually opened: each linked
 * note marked read or not, and the other files they read. Pure, for TaskContext.
 */

export interface ContextNote {
  mapId: ID
  path: string
  /** When an agent last read it; undefined when no agent opened it. */
  readAt?: string
}

export interface ContextMap {
  map: MindMap
  notes: ContextNote[]
}

export interface ContextFile {
  path: string
  /** The path as shown: relative to the task's folder, a skill's name, or ~ for home. */
  label: string
  at: string
}

export function buildContext(task: Task, project: Project, files: Record<ID, MapFile[]>): { maps: ContextMap[]; files: ContextFile[] } {
  const reads = task.reads ?? []
  const readNotes = new Map<string, string>()
  for (const read of reads) if (read.note) readNotes.set(noteKey(read.note.mapId, read.note.path), read.at)

  const maps = project.maps
    .filter((map) => task.mapIds.includes(map.id))
    .map((map) => ({
      map,
      notes: (files[map.id] ?? []).map((file) => ({ mapId: map.id, path: file.path, readAt: readNotes.get(noteKey(map.id, file.path)) })),
    }))

  const bases = [task.workspace.worktree?.path, task.workspace.cwd, project.repoPath].filter((b): b is string => !!b)
  const other = reads
    .filter((read) => !read.note)
    .map((read) => ({ path: read.path, label: labelOf(read, bases), at: read.at }))
    .reverse() // Newest first.
  return { maps, files: other }
}

export const noteKey = (mapId: ID, path: string) => `${mapId}\0${path}`

function labelOf(read: ContextRead, bases: string[]): string {
  if (read.path.startsWith('skill:')) return `${read.path.slice(6)} (skill)`
  const base = bases.find((b) => read.path.startsWith(`${b.replace(/\/+$/, '')}/`))
  if (base) return read.path.slice(base.replace(/\/+$/, '').length + 1)
  return read.path.replace(/^\/(Users|home)\/[^/]+/, '~')
}

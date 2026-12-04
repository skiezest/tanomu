import type { AgentRunRequest } from '@shared/bridge'
import type { ContextRead, ID, MapFile } from '@shared/types'
import { posix } from 'node:path'

/**
 * The linked mind maps of a run, laid out as files the agent can open: where each
 * note lives (its map's folder, the worktree's copy of it, or a folder Scop writes
 * notes-in-the-workspace to), and the reverse lookup that turns a path the agent
 * read back into a note. Pure; writing the files is the caller's job.
 */

export interface RunMap {
  mapId?: ID
  name: string
  /** The folder on disk the agent should open notes in. */
  dir: string
  /** Other folders holding the same notes (the repo behind a worktree). */
  mirrors: string[]
  /** The notes as the renderer sent them. */
  files: MapFile[]
  /** True when Scop writes the notes to `dir` for this run (the map has no folder of its own). */
  materialized: boolean
}

/**
 * Where each map's notes are. A map rooted in the repo is opened in the worktree
 * the agent runs in, so it reads the copy on its own branch.
 */
export function planContext(request: Pick<AgentRunRequest, 'context' | 'repo'>, cwd: string, scratchDir: (mapName: string, index: number) => string): RunMap[] {
  return request.context.map((map, index) => {
    if (!map.root) return { mapId: map.mapId, name: map.map, dir: scratchDir(map.map, index), mirrors: [], files: map.files, materialized: true }
    const root = trimSlash(map.root)
    const repo = request.repo && trimSlash(request.repo)
    const inRepo = repo && repo !== trimSlash(cwd) && (root === repo || root.startsWith(`${repo}/`))
    const dir = inRepo ? posix.join(cwd, root.slice(repo.length)) : root
    return { mapId: map.mapId, name: map.map, dir: trimSlash(dir), mirrors: dir === root ? [] : [root], files: map.files, materialized: false }
  })
}

/** Absolute path (or "skill:<name>") → the note it is. */
export type NoteIndex = Map<string, { mapId: ID; path: string }>

export function indexNotes(maps: readonly RunMap[]): NoteIndex {
  const index: NoteIndex = new Map()
  for (const map of maps) {
    if (!map.mapId) continue
    for (const file of map.files) {
      const note = { mapId: map.mapId, path: file.path }
      for (const dir of [map.dir, ...map.mirrors]) index.set(posix.join(dir, file.path), note)
      const skill = /(?:^|\/)\.(?:claude|agents)\/skills\/([^/]+)\/SKILL\.md$/.exec(file.path)?.[1]
      if (skill && !index.has(`skill:${skill}`)) index.set(`skill:${skill}`, note)
    }
  }
  return index
}

/** Marks the reads that are notes of linked maps. */
export function annotateReads(reads: readonly ContextRead[], index: NoteIndex): ContextRead[] {
  return reads.map((read) => {
    const note = index.get(read.path)
    return note ? { ...read, note } : read
  })
}

/** A note's title (first H1, else the file name) and its front matter description, for the prompt's index. */
export function describeNote(file: MapFile): { title: string; description?: string } {
  const front = /^---\n([\s\S]*?)\n---\n?/.exec(file.content)
  const description = front && /^description:\s*(.+)$/m.exec(front[1])?.[1].trim().replace(/^["']|["']$/g, '')
  const body = front ? file.content.slice(front[0].length) : file.content
  const heading = /^#\s+(.+)$/m.exec(body)?.[1].trim()
  const name = (front && /^name:\s*(.+)$/m.exec(front[1])?.[1].trim()) || heading || posix.basename(file.path, '.md')
  return { title: name, description: description || firstLine(body, heading) }
}

/** The first prose line after the heading, so an index entry says what the note is about. */
function firstLine(body: string, heading?: string): string | undefined {
  const line = body
    .split('\n')
    .map((l) => l.trim())
    .find((l) => l && !l.startsWith('#') && l !== heading && !/^[-*>|`]/.test(l))
  return line ? (line.length > 140 ? `${line.slice(0, 139)}…` : line) : undefined
}

const trimSlash = (path: string) => (path.length > 1 ? path.replace(/\/+$/, '') : path)

import { posix } from 'node:path'
import type { SetupFile } from '@shared/evals'
import { describeNote } from '../agent/context'

/**
 * Where a setup's files go in its throwaway folder. A codebase's skills and instructions keep their place
 * (`.claude/skills/x/SKILL.md`, `CLAUDE.md`), so Claude Code loads them the way it does in the codebase; notes go under
 * `notes/<map>/` and are listed in the system prompt, the way a task run lists its linked maps. Pure.
 */

export interface PlacedFile {
  /** Relative to the folder, "/"-separated. */
  path: string
  content: string
  /** Listed for the agent: a note it wouldn't find on its own. */
  listed: boolean
  source: SetupFile
}

export function layoutSetup(files: readonly SetupFile[]): PlacedFile[] {
  const taken = new Set<string>()
  const folders = notesFolders(files)
  const placed: PlacedFile[] = []
  for (const file of files) {
    const own = posix.normalize(file.path)
    // Never outside the folder, whatever a path says.
    if (own.startsWith('../') || posix.isAbsolute(own)) continue
    // A second CLAUDE.md (two codebases in one setup) can't take the first one's place: it goes with the notes.
    const asSkill = file.kind === 'skills' && !taken.has(own)
    const path = asSkill ? own : posix.join('notes', folders.get(file.mapId)!, own)
    if (taken.has(path)) continue
    taken.add(path)
    placed.push({ path, content: file.content, listed: !asSkill, source: file })
  }
  return placed
}

/** One folder name per map, from its name, unique in the setup. */
function notesFolders(files: readonly SetupFile[]): Map<string, string> {
  const folders = new Map<string, string>()
  const used = new Set<string>()
  for (const file of files) {
    if (folders.has(file.mapId)) continue
    const base = slug(file.mapName) || 'map'
    let name = base
    for (let n = 2; used.has(name); n++) name = `${base}-${n}`
    used.add(name)
    folders.set(file.mapId, name)
  }
  return folders
}

const slug = (name: string) =>
  name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')

const MAX_CONTEXT_CHARS = 30_000

/** The system prompt's list of notes, like a task run's "Context from mind maps"; empty with no notes. */
export function notesContext(placed: readonly PlacedFile[], folder: string): string {
  const notes = placed.filter((file) => file.listed && file.path.endsWith('.md'))
  if (!notes.length) return ''
  let budget = MAX_CONTEXT_CHARS
  const lines = [
    '# Notes',
    'These notes are in your folder: markdown files that reference each other with [[wiki links]]. Open the ones that bear on what you are asked before you start, and follow their links when they help.',
    '',
  ]
  for (const note of notes) {
    const { title, description } = describeNote({ path: note.path, content: note.content })
    const line = `- ${posix.join(folder, note.path)}: ${title}${description ? ` — ${description}` : ''}`
    if (line.length > budget) {
      lines.push('(More notes were left out for length.)')
      break
    }
    budget -= line.length
    lines.push(line)
  }
  return lines.join('\n')
}

import type { NoteEdit, NoteProposal } from '@shared/types'
import { applyEdits } from '@shared/note-proposal'
import { posix } from 'node:path'
import type { RunMap } from './context'

/** What the agent sends with scop_propose_note. */
export interface ProposeNoteArgs {
  map?: string
  path: string
  content?: string
  edits?: NoteEdit[]
  reason: string
}

/**
 * Turns an agent's scop_propose_note call into a proposal for the user: finds the
 * linked map, reads the note as it is now, and works out the note after the change.
 * Throws with a message the agent can act on when the call doesn't fit.
 */
export async function buildNoteProposal(
  args: ProposeNoteArgs,
  maps: readonly RunMap[],
  read: (map: RunMap, path: string) => Promise<string | undefined>,
): Promise<NoteProposal> {
  const linked = maps.filter((m) => m.mapId)
  if (linked.length === 0) throw new Error('This task has no linked mind maps to update. Put what you learned in your summary instead.')

  const { map, path } = locate(args, linked)
  if (!/\.mdc?$/.test(path)) throw new Error(`Notes are Markdown files; "${path}" should end in .md.`)
  const hasContent = typeof args.content === 'string'
  const edits = args.edits?.filter((e) => e.find)
  if (hasContent === !!edits?.length) throw new Error('Give either `content` (the whole note) or `edits` (find/replace pairs), not both.')
  if (!args.reason?.trim()) throw new Error('Say in `reason` why this is worth keeping.')

  const before = await read(map, path)
  let after: string
  if (edits?.length) {
    if (before === undefined) throw new Error(`${map.name} has no note "${path}". To add one, pass its whole \`content\`.`)
    const applied = applyEdits(before, edits)
    if (!applied.ok) throw new Error(`${applied.problem} Re-read the note and try again.`)
    after = applied.content
  } else after = withNewline(args.content ?? '')

  if (after === (before ?? '')) throw new Error('That leaves the note unchanged.')
  return { mapId: map.mapId!, mapName: map.name, path, before: before ?? '', after, edits: edits?.length ? edits : undefined, reason: args.reason.trim(), state: 'pending' }
}

/** The map and the note's path inside it, from a map name (or id) and a relative or absolute path. */
function locate(args: ProposeNoteArgs, maps: readonly RunMap[]): { map: RunMap; path: string } {
  const raw = args.path.trim()
  if (posix.isAbsolute(raw)) {
    for (const map of maps) {
      for (const dir of [map.dir, ...map.mirrors]) {
        if (raw.startsWith(`${dir}/`)) return { map, path: clean(raw.slice(dir.length + 1)) }
      }
    }
    throw new Error(`"${raw}" isn't in a linked map. Linked maps: ${names(maps)}.`)
  }
  const wanted = args.map?.trim().toLowerCase()
  const map = wanted ? maps.find((m) => m.name.toLowerCase() === wanted || m.mapId === args.map) : maps.length === 1 ? maps[0] : undefined
  if (!map) throw new Error(wanted ? `No linked map is called "${args.map}". Linked maps: ${names(maps)}.` : `Say which map: ${names(maps)}.`)
  return { map, path: clean(raw) }
}

function clean(path: string): string {
  const normal = posix.normalize(path.replace(/^\.\//, ''))
  if (!normal || normal.startsWith('..') || posix.isAbsolute(normal)) throw new Error(`"${path}" must be a path inside the map.`)
  return normal
}

const names = (maps: readonly RunMap[]) => maps.map((m) => `"${m.name}"`).join(', ')
const withNewline = (text: string) => (text.endsWith('\n') ? text : `${text}\n`)


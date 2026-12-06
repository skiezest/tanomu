import type { Ghosts } from '@shared/proposals'
import { dirName, fileName, ghostId, isSkillFile, stripExtension } from '../links'
import type { GraphInput, GraphNodeInput } from './engine'

/**
 * Puts the notes the Delegate proposes on a map's graph, as dashed outlines hanging off the note they'd
 * be linked from (`anchor`: the proposal's `from`, else the map's entry note). An unresolved [[link]]
 * that already names a proposed note (the Delegate linked it before writing it) becomes a link to it,
 * so there aren't two dots for one note. Once a note is written it's on the graph as itself, with the
 * same id, and the engine turns its outline solid in place.
 */
export function withProposed<T extends GraphInput>(input: T, ghosts: Ghosts | undefined, prefix: (id: string) => string, anchor?: string): T {
  if (!ghosts?.notes.length) return input
  const ids = new Set(input.nodes.map((n) => n.id))
  const replaced = new Map<string, string>()
  const added: GraphNodeInput[] = []
  for (const note of ghosts.notes) {
    const id = prefix(note.path)
    if (ids.has(id)) continue
    for (const key of linkKeys(note)) {
      const unresolved = prefix(ghostId(key))
      if (ids.has(unresolved)) replaced.set(unresolved, id)
    }
    added.push({ id, label: graphLabel(note.path), proposed: true })
  }
  if (!added.length) return input

  const nodes = [...input.nodes.filter((n) => !replaced.has(n.id)), ...added]
  const links = input.links.map((l) => ({ ...l, source: replaced.get(l.source) ?? l.source, target: replaced.get(l.target) ?? l.target }))
  if (anchor && ids.has(anchor)) {
    const joined = new Set(links.flatMap((l) => [`${l.source}>${l.target}`, `${l.target}>${l.source}`]))
    for (const { id } of added) if (!joined.has(`${anchor}>${id}`)) links.push({ source: anchor, target: id, kind: 'link' })
  }
  return { ...input, nodes, links }
}

/** The label the note will have on the graph once it's written (links.ts noteTitle), so it doesn't change as it turns solid. */
function graphLabel(path: string): string {
  return isSkillFile(path) ? fileName(dirName(path)) || 'SKILL' : stripExtension(fileName(path))
}

/** The lower-cased names a [[link]] may use for a proposed note, as links.ts resolves them. */
function linkKeys(note: { path: string; title: string }): string[] {
  const keys = [stripExtension(note.path), stripExtension(fileName(note.path)), note.title]
  if (isSkillFile(note.path)) keys.push(fileName(dirName(note.path)))
  return keys.map((key) => key.toLowerCase())
}

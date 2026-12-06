import type { DelegateToolCall, DelegateToolResult } from '@shared/bridge'
import { proposalSnippet } from '@shared/proposals'
import { noteTitle, readMapFiles } from '@/features/maps'
import { updateReply } from '../reply'
import { fail, ok, type ToolContext } from './lookup'
import { findMap, findNote } from './notes'
import { checkNotePath } from './validate'

type Args = Extract<DelegateToolCall, { tool: 'propose_branch' }>['args']

/**
 * New notes for a map, asked before they're written: a checklist with Add branch under the reply, and the
 * notes as ghosts on the map's graph, hanging off `from` (shared/proposals.ts). Nothing is written yet.
 */
export async function proposeBranch(args: Args, ctx: ToolContext): Promise<DelegateToolResult> {
  const found = findMap(args.projectKey, args.mapName, ctx)
  if ('error' in found) return found.error
  const { map } = found
  const files = await readMapFiles(map)

  const notes: { path: string; title: string; about?: string }[] = []
  for (const note of args.notes) {
    const path = checkNotePath(note.path)
    if (!path.ok) return fail(path.error)
    if (files.some((f) => f.path.toLowerCase() === path.value.toLowerCase())) return fail(`${map.name} already has ${path.value}. Leave it out of the proposal, or change it with scop_manage_map edit_note.`)
    if (notes.some((n) => n.path === path.value)) continue
    notes.push({ path: path.value, title: note.title.trim() || path.value, about: note.about })
  }
  if (!notes.length) return fail('Propose at least one note.')

  const from = args.from?.trim() ? findNote(files, args.from) : undefined
  if (args.from?.trim() && !from) return fail(`${map.name} has no note "${args.from}" to hang the branch off. Leave from out, or name one that exists.`)

  const snippet = proposalSnippet(map.name, notes, { title: args.title, fromTitle: from && noteTitle(from) })
  updateReply(ctx.turnId, (m) => ({ ...m, snippet, proposal: { mapId: map.id, from: from?.path, notes: notes.map(({ path, title }) => ({ path, title })) } }))
  return ok(
    `The proposal is under your reply, and its notes are on ${map.name}'s graph as ghosts. End your turn now without repeating it. The notes the user keeps arrive as their next message, by path. Then ${from ? `link them all from ${from.path} first (one edit_note), and ` : ''}write each one: on the graph each ghost turns into its note in place.`,
  )
}

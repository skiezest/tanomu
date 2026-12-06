import { parseSnippet, type Snippet } from './snippets'
import type { DelegateMessage, ID, BranchProposal } from './types'

/**
 * The Delegate's proposals of new notes (a new branch of a map). It sends the notes as data with
 * `propose_branch`; Tanomu asks with its own checklist and Add branch, and the map's graph draws the
 * notes as ghosts hanging off the note they'd be linked from, until the user answers. The notes the
 * user keeps stay ghosts for a moment longer, while the Delegate writes them, so each ghost turns
 * into its note in place. Pure, so the renderer, the browser demo and tests share it.
 */

/** One proposed note, as the Delegate sends it. */
export interface ProposedNoteInput {
  /** Path in the map, e.g. "accessibility.md" or ".claude/skills/release/SKILL.md". */
  path: string
  title: string
  /** One line on what it would hold. */
  about?: string
}

/** The answer that accepts a proposal: its first action. */
export const ADD_BRANCH = 'Add branch'
export const NOT_NOW = 'Not now'

/** How long the notes picked with Add branch stay ghosts while the Delegate writes them. */
export const PICKED_HOLD_MS = 90_000

/** The checklist that asks about a proposal: every note ticked, Add branch and Not now. */
export function proposalSnippet(mapName: string, notes: ProposedNoteInput[], options: { title?: string; fromTitle?: string } = {}): Snippet {
  const parsed = parseSnippet({
    title: options.title?.trim() || `A branch for ${mapName}`,
    blocks: [
      {
        type: 'checklist',
        title: options.fromTitle ? `New notes, linked from ${options.fromTitle}` : 'New notes',
        items: notes.map((note) => ({ id: note.path, label: note.title, ...(note.about?.trim() && { detail: note.about.trim() }) })),
        checked: notes.map((_, i) => i),
      },
    ],
    actions: [
      { label: ADD_BRANCH, style: 'primary' },
      { label: NOT_NOW, style: 'secondary' },
    ],
  })
  if (!parsed.ok) throw new Error(`Proposal snippet: ${parsed.problem}`)
  return parsed.value
}

/** The ghosts a map's graph shows: the latest proposal for it, unanswered, or the notes picked from it a moment ago. */
export interface Ghosts {
  from?: string
  notes: { path: string; title: string }[]
}

/**
 * What a map's graph draws as proposed notes, from the Delegate's conversation: every note of the latest
 * unanswered proposal for the map, or, once Add branch was pressed, the picked ones for PICKED_HOLD_MS.
 * Notes that exist already are left out: they're on the graph as themselves. So are notes written since
 * and then undone: taking them back shouldn't bring their ghosts back.
 */
export function pendingGhosts(messages: readonly DelegateMessage[], mapId: ID, exists: (path: string) => boolean, now: number): Ghosts | undefined {
  for (let i = messages.length - 1; i >= 0; i--) {
    const { proposal, snippet } = messages[i]
    if (proposal?.mapId !== mapId || !snippet) continue
    const written = new Set(messages.slice(i + 1).flatMap((m) => m.changes ?? []).flatMap((c) => (c.open?.mapId === mapId ? [c.open.path] : [])))
    const notes = keptNotes(proposal, snippet, now)?.filter((note) => !exists(note.path) && !written.has(note.path))
    return notes?.length ? { from: proposal.from, notes } : undefined
  }
  return undefined
}

function keptNotes(proposal: BranchProposal, snippet: Snippet, now: number): BranchProposal['notes'] | undefined {
  const { answer } = snippet
  if (!answer) return proposal.notes
  if (answer.action !== 0 || now - Date.parse(answer.at) > PICKED_HOLD_MS) return undefined
  const block = snippet.blocks.findIndex((b) => b.type === 'checklist')
  const picked = new Set((answer.picks[block] ?? []).map((i) => (snippet.blocks[block]?.type === 'checklist' ? snippet.blocks[block].items[i]?.id : undefined)))
  return proposal.notes.filter((note) => picked.has(note.path))
}

/** When the ghosts next change on their own (the hold after Add branch runs out), for a timer; undefined when they won't. */
export function ghostsExpireAt(messages: readonly DelegateMessage[], mapId: ID): number | undefined {
  for (let i = messages.length - 1; i >= 0; i--) {
    const { proposal, snippet } = messages[i]
    if (proposal?.mapId !== mapId || !snippet) continue
    return snippet.answer?.action === 0 ? Date.parse(snippet.answer.at) + PICKED_HOLD_MS : undefined
  }
  return undefined
}

import type { ID, Task, ThreadEntry } from '@shared/types'
import { resolveProposal } from '@shared/note-proposal'
import { toast } from '@/ds'
import { readNote, writeNote } from '@/features/maps'
import { useScop } from '@/state/store'

/**
 * Agents' proposed note updates (scop_propose_note): accept writes the note
 * through the maps layer (disk for folder maps, the workspace otherwise), dismiss
 * just closes it. Either way the proposal stays in the thread as a record.
 */

export type ProposalEntry = Extract<ThreadEntry, { kind: 'proposal' }>

export const pendingProposals = (task: Pick<Task, 'thread'>): ProposalEntry[] =>
  task.thread.filter((e): e is ProposalEntry => e.kind === 'proposal' && e.state === 'pending')

/** The proposal Y and N act on: the oldest one still open, so they're decided in order. */
export const nextProposal = (task: Pick<Task, 'thread'> | undefined) => (task ? pendingProposals(task)[0] : undefined)

export const ACCEPT_PROPOSAL_BINDING = 'y'
export const DISMISS_PROPOSAL_BINDING = 'n'

export async function acceptProposal(taskId: ID, entryId: ID): Promise<void> {
  const found = lookup(taskId, entryId)
  if (!found) return
  const { proposal, task } = found
  const map = useScop.getState().projects.find((p) => p.id === task.projectId)?.maps.find((m) => m.id === proposal.mapId)
  if (!map) {
    toast({ title: 'That map is gone', body: `“${proposal.mapName}” was removed, so the note can’t be saved.` })
    return
  }
  try {
    const current = await readNote(map, proposal.path)
    const resolved = resolveProposal(current, proposal)
    if (!resolved.ok) {
      toast({ title: 'Couldn’t apply the update', body: `${resolved.problem} Open ${proposal.path} to merge it by hand.` })
      return
    }
    await writeNote(map, proposal.path, resolved.content)
    setState(taskId, entryId, 'accepted')
  } catch (error) {
    toast({ title: 'Couldn’t save the note', body: error instanceof Error ? error.message : String(error) })
  }
}

export function dismissProposal(taskId: ID, entryId: ID): void {
  if (lookup(taskId, entryId)) setState(taskId, entryId, 'dismissed')
}

function lookup(taskId: ID, entryId: ID) {
  const task = useScop.getState().tasks.find((t) => t.id === taskId)
  const proposal = task?.thread.find((e): e is ProposalEntry => e.id === entryId && e.kind === 'proposal')
  return task && proposal?.state === 'pending' ? { task, proposal } : undefined
}

function setState(taskId: ID, entryId: ID, state: ProposalEntry['state']) {
  const task = useScop.getState().tasks.find((t) => t.id === taskId)
  if (!task) return
  useScop.getState().updateTask(taskId, { thread: task.thread.map((e) => (e.id === entryId && e.kind === 'proposal' ? { ...e, state } : e)) })
}

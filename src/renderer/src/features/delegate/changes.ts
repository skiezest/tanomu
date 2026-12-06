import type { DelegateChange, ID } from '@shared/types'
import { toast } from '@/ds'
import { newId } from '@/state/ids'
import { owned } from '@/state/owner'
import { useScop } from '@/state/store'
import { lastUndoable, withChangeState } from './changeLog'
import { updateReply } from './reply'

/**
 * Every change the Delegate makes becomes a row under its reply. Cheap changes
 * carry an undo; destructive ones wait as a confirm row and apply only when you
 * say so. The actions live here, in memory: after a reload the rows are history.
 */

/** Where a change's row is: the message it's under, and its id. */
export interface ChangeRow {
  messageId: ID
  changeId: ID
}

/** What a confirmed change runs, given its row. It may hand back how to undo it. */
export type Apply = (row: ChangeRow) => void | (() => void) | Promise<void | (() => void)>

const undos = new Map<ID, () => void>()
const confirms = new Map<ID, Apply>()

/** Records a change that already happened; `open` is the note it changed, which its row opens. */
export function recordChange(turnId: ID, summary: string, undo?: () => void, open?: DelegateChange['open']): void {
  const id = newId()
  if (undo) undos.set(id, undo)
  appendChange(turnId, { id, summary, state: 'applied', ...(open && { open }) })
}

/** Puts a change in front of the user to confirm. Nothing happens until they do. */
export function askToConfirm(turnId: ID, summary: string, apply: Apply): void {
  const id = newId()
  confirms.set(id, apply)
  appendChange(turnId, { id, summary, state: 'pending', danger: true })
}

/** In the menu bar panel: which changes the owner can still undo or confirm, since the actions themselves live in its memory. */
let mirrored: { undoable: Set<ID>; confirmable: Set<ID> } | undefined

export function mirrorChanges(undoable: ID[], confirmable: ID[]): void {
  mirrored = { undoable: new Set(undoable), confirmable: new Set(confirmable) }
}

/** What the owner tells the panel. */
export const changeIds = () => ({ undoable: [...undos.keys()], confirmable: [...confirms.keys()] })

export const canUndo = (changeId: ID) => (mirrored ? mirrored.undoable.has(changeId) : undos.has(changeId))
export const canConfirm = (changeId: ID) => (mirrored ? mirrored.confirmable.has(changeId) : confirms.has(changeId))

export const confirmChange = owned('delegate.confirmChange', confirmChangeAsOwner)
async function confirmChangeAsOwner(messageId: ID, changeId: ID): Promise<void> {
  const apply = confirms.get(changeId)
  if (!apply) return
  confirms.delete(changeId)
  try {
    const undo = await apply({ messageId, changeId })
    if (undo) undos.set(changeId, undo)
    setState(messageId, changeId, 'applied')
  } catch (error) {
    setState(messageId, changeId, 'cancelled')
    toast({ title: 'Couldn’t make that change', body: error instanceof Error ? error.message : String(error) })
  }
}

export const cancelChange = owned('delegate.cancelChange', cancelChangeAsOwner)
function cancelChangeAsOwner(messageId: ID, changeId: ID): void {
  confirms.delete(changeId)
  setState(messageId, changeId, 'cancelled')
}

export const undoChange = owned('delegate.undoChange', undoChangeAsOwner)
function undoChangeAsOwner(messageId: ID, changeId: ID): void {
  const undo = undos.get(changeId)
  if (!undo) return
  undos.delete(changeId)
  undo()
  setState(messageId, changeId, 'undone')
}

/**
 * ⌘Z in the Delegate: undoes the newest change that can still be undone in the conversation
 * you're looking at, or in a deleted project's (deleting the project you're talking to takes
 * its conversation, and the delete's row, out of sight).
 */
export function undoLastChange(): boolean {
  const state = useScop.getState()
  const live = new Set(state.projects.map((p) => p.id))
  const reachable = state.delegate.filter((m) => m.projectId === state.activeProjectId || !live.has(m.projectId ?? ''))
  const target = lastUndoable(reachable, canUndo)
  if (!target) return false
  undoChange(target.messageId, target.changeId)
  return true
}

function appendChange(turnId: ID, change: DelegateChange) {
  updateReply(turnId, (m) => ({ ...m, changes: [...(m.changes ?? []), change] }))
}

function setState(messageId: ID, changeId: ID, state: DelegateChange['state']) {
  useScop.getState().updateDelegateMessage(messageId, (m) => withChangeState(m, changeId, state))
}


import type { DelegateChange, DelegateMessage, ID } from '@shared/types'

/**
 * The record of what the Delegate changed: rows under its replies, newest last.
 * ⌘Z walks back through the ones that can still be undone. Pure.
 */

export interface ChangeRef {
  messageId: ID
  changeId: ID
}

/** The newest applied change that can still be undone. */
export function lastUndoable(messages: readonly DelegateMessage[], canUndo: (changeId: ID) => boolean): ChangeRef | undefined {
  for (let m = messages.length - 1; m >= 0; m--) {
    const changes = messages[m].changes ?? []
    for (let c = changes.length - 1; c >= 0; c--) {
      const change = changes[c]
      if (change.state === 'applied' && canUndo(change.id)) return { messageId: messages[m].id, changeId: change.id }
    }
  }
  return undefined
}

/** The message with one change moved to a new state. */
export function withChangeState(message: DelegateMessage, changeId: ID, state: DelegateChange['state']): DelegateMessage {
  if (!message.changes?.some((c) => c.id === changeId)) return message
  return { ...message, changes: message.changes.map((c) => (c.id === changeId ? { ...c, state } : c)) }
}

/** Confirmations still waiting on the user, oldest first. */
export function pendingChanges(messages: readonly DelegateMessage[]): ChangeRef[] {
  return messages.flatMap((m) => (m.changes ?? []).filter((c) => c.state === 'pending').map((c) => ({ messageId: m.id, changeId: c.id })))
}

/**
 * The Delegate's history is short and disposable: only the last few exchanges
 * stay open, older ones fold behind one row. Returns where the open part starts.
 * An exchange begins at a message of yours, or at an update the Delegate posted
 * on its own; a pending confirmation keeps its exchange open.
 */
export function openFrom(messages: readonly DelegateMessage[], keepExchanges: number): number {
  let starts = 0
  let index = messages.length
  for (let i = messages.length - 1; i >= 0; i--) {
    if (!startsExchange(messages[i])) continue
    if (starts === keepExchanges) break
    starts += 1
    index = i
  }
  if (starts < keepExchanges) index = 0
  const pending = messages.findIndex((m) => m.changes?.some((c) => c.state === 'pending'))
  return pending >= 0 ? Math.min(index, exchangeStart(messages, pending)) : index
}

function exchangeStart(messages: readonly DelegateMessage[], at: number): number {
  for (let i = at; i >= 0; i--) if (startsExchange(messages[i])) return i
  return 0
}

const startsExchange = (message: DelegateMessage) => message.author === 'user' || message.update === true || message.from !== undefined

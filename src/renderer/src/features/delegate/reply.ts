import type { DelegateMessage, ID } from '@shared/types'
import { now } from '@/state/ids'
import { useScop } from '@/state/store'

/** The Delegate's reply to a turn shares the turn's id, so tool calls and text land on the same message. */
export const replyId = (turnId: ID) => `${turnId}:reply`

/** Which project's conversation each turn belongs to, by turn id: set when the turn starts, and from each of its events. */
const turnProjects = new Map<ID, ID>()

/** Ties a turn to its project's conversation. */
export function bindTurn(turnId: ID, projectId: ID): void {
  turnProjects.set(turnId, projectId)
}

/** A message of any project's conversation. */
export const delegateMessage = (messageId: ID) => useScop.getState().delegate.find((m) => m.id === messageId)

/** The text of the Delegate's reply to a turn so far, trimmed. */
export const replyText = (turnId: ID) => delegateMessage(replyId(turnId))?.text.trim() ?? ''

/** Updates the Delegate's reply to a turn, creating it in the turn's conversation on first use. */
export function updateReply(turnId: ID, fn: (message: DelegateMessage) => DelegateMessage) {
  const store = useScop.getState()
  const id = replyId(turnId)
  if (!delegateMessage(id)) {
    store.appendDelegateMessage(turnProjects.get(turnId) ?? store.activeProjectId, { id, author: 'delegate', text: '', createdAt: now() })
  }
  store.updateDelegateMessage(id, fn)
}

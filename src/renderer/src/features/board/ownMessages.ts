import type { ThreadEntry } from '@shared/types'

/** A message you wrote on the task yourself, not one the Delegate passed on for you. */
export function isOwnMessage(entry: ThreadEntry): boolean {
  return entry.kind === 'message' && entry.author === 'user' && entry.via !== 'delegate'
}

/** The id of the latest message you wrote on the task yourself. */
export function lastOwnMessageId(thread: readonly ThreadEntry[]): string | undefined {
  return thread.findLast(isOwnMessage)?.id
}

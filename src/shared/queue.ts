import type { LinkPreview } from './links'
import type { AgentState, Attachment, ID, ISODate } from './types'

/**
 * A message you sent while its agent (a task's, or a project's Delegate) was busy. It waits, in
 * order, and goes to the agent as your next turn once the current one ends. Until then it can be
 * edited, removed or sent right away, which interrupts the agent.
 */
export interface QueuedMessage {
  id: ID
  text: string
  attachments?: Attachment[]
  /** Linear issues and Slack threads linked in a message to the Delegate, read for its prompt. */
  links?: LinkPreview[]
  createdAt: ISODate
  /** The Delegate queued it on your word. */
  via?: 'delegate'
  /** You took what you're looking at out of this message (the chip in the Delegate's message box): the Delegate isn't told. */
  withoutView?: true
}

/**
 * Whether a task's queue goes to its agent now: its turn is over (done, a question, a failure) and
 * nothing holds the queue. Stopping the agent holds it, as does editing one of its messages.
 */
export function canDeliver(agent: Pick<AgentState, 'state' | 'permission'>, queue: readonly QueuedMessage[] | undefined, editing?: ID): boolean {
  if (!queue?.length || agent.permission) return false
  if (editing && queue.some((m) => m.id === editing)) return false
  return agent.state === 'done' || agent.state === 'waiting' || agent.state === 'error' || agent.state === 'idle'
}

/**
 * What a task's queue is waiting for, for the line above it. Working: the turn to end. Asking: your
 * answer to the agent's permission prompt. Stopped: your word. Ready: nothing, it goes now.
 */
export type QueueStatus = 'working' | 'asking' | 'stopped' | 'ready'

export function queueStatus(agent: Pick<AgentState, 'state' | 'permission'>): QueueStatus {
  if (agent.permission) return 'asking'
  if (agent.state === 'running' || agent.state === 'queued') return 'working'
  return agent.state === 'stopped' ? 'stopped' : 'ready'
}

/** What the agent reads for several queued messages delivered as one turn: each as written, in order. */
export function queuedPrompt(messages: readonly Pick<QueuedMessage, 'text'>[]): string {
  return messages
    .map((m) => m.text.trim())
    .filter(Boolean)
    .join('\n\n')
}

/** Everything several queued messages carry, as one turn: the prompt, their files and their links, in order. */
export function mergeQueued(messages: readonly QueuedMessage[]): { text: string; attachments: Attachment[]; links: LinkPreview[] } {
  return {
    text: queuedPrompt(messages),
    attachments: messages.flatMap((m) => m.attachments ?? []),
    links: messages.flatMap((m) => m.links ?? []),
  }
}

/** The queue without `id` (the first message when no id is given), and the message taken out (for Send now). */
export function takeQueued(queue: readonly QueuedMessage[], id?: ID): { taken?: QueuedMessage; rest: QueuedMessage[] } {
  const taken = id ? queue.find((m) => m.id === id) : queue[0]
  return { taken, rest: queue.filter((m) => m !== taken) }
}

/**
 * The queue with one message's text changed. Emptied of text and files, the message goes: an
 * edit that clears it is a removal.
 */
export function editQueued(queue: readonly QueuedMessage[], id: ID, text: string): QueuedMessage[] {
  return queue.flatMap((m) => {
    if (m.id !== id) return [m]
    if (!text.trim() && !m.attachments?.length && !m.links?.length) return []
    return [{ ...m, text: text.trim() }]
  })
}

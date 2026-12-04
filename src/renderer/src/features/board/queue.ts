import { create } from 'zustand'
import { canDeliver, editQueued, takeQueued, type QueuedMessage } from '@shared/queue'
import type { Attachment, ID } from '@shared/types'
import { newId, now } from '@/state/ids'
import { owned } from '@/state/owner'
import { useScop, type ScopState } from '@/state/store'
import { deliverQueued, stopAgent } from './agentActions'
import { isAgentBusy } from './taskMeta'

/**
 * Messages you send while an agent is busy wait in a queue and go, in order, once its turn ends
 * (shared/queue.ts). A task keeps its queue on the task, a project's Delegate on the project, so
 * both are saved with the workspace and survive a restart. This file holds what both share
 * (editing, removing, holding while you edit) and the task side: delivery when a turn ends, and
 * Send now, which interrupts the agent. The Delegate's side is in features/delegate/delegate.ts.
 */

/** Whose queue: a task's (its id) or a project's Delegate's (`delegate:<project id>`). */
export type QueueKey = string

const DELEGATE = 'delegate:'
export const delegateQueueKey = (projectId: ID): QueueKey => `${DELEGATE}${projectId}`
const delegateProjectOf = (key: QueueKey) => (key.startsWith(DELEGATE) ? key.slice(DELEGATE.length) : undefined)

const NONE: QueuedMessage[] = []

/** The messages waiting in a queue, oldest first. */
export function queueOf(key: QueueKey, s: Pick<ScopState, 'tasks' | 'projects'> = useScop.getState()): QueuedMessage[] {
  const projectId = delegateProjectOf(key)
  if (projectId) return s.projects.find((p) => p.id === projectId)?.delegateQueue ?? NONE
  return s.tasks.find((t) => t.id === key)?.queue ?? NONE
}

function writeQueue(key: QueueKey, queue: QueuedMessage[]) {
  const next = queue.length ? queue : undefined
  const projectId = delegateProjectOf(key)
  if (projectId) useScop.getState().updateProject(projectId, { delegateQueue: next })
  else useScop.getState().updateTask(key, { queue: next })
}

/** A message ready to queue. */
export function queuedMessage(text: string, attachments: Attachment[] = [], extra: Partial<QueuedMessage> = {}): QueuedMessage {
  return { id: newId(), text, attachments: attachments.length ? attachments : undefined, createdAt: now(), ...extra }
}

export const addToQueue = owned('queue.add', (key: QueueKey, message: QueuedMessage) => writeQueue(key, [...queueOf(key), message]))

/** Changes a queued message's text; emptied, it is removed. */
export const editQueuedMessage = owned('queue.edit', (key: QueueKey, id: ID, text: string) => writeQueue(key, editQueued(queueOf(key), id, text)))

export const removeQueuedMessage = owned('queue.remove', (key: QueueKey, id: ID) => writeQueue(key, queueOf(key).filter((m) => m.id !== id)))

/** Takes a message out of its queue to send it now (the first one when no id is given). */
export function takeFromQueue(key: QueueKey, id?: ID): QueuedMessage | undefined {
  const { taken, rest } = takeQueued(queueOf(key), id)
  if (taken) writeQueue(key, rest)
  return taken
}

/** Empties a queue, handing back what was in it. */
export function takeAllFromQueue(key: QueueKey): QueuedMessage[] {
  const queue = queueOf(key)
  if (queue.length) writeQueue(key, [])
  return queue
}

/**
 * The message being edited in each queue, by queue key. A queue doesn't go while one of its
 * messages is open for editing; it goes once you save or cancel. Not saved: a restart closes the editor.
 */
export const useQueueHolds = create<Record<QueueKey, ID | undefined>>(() => ({}))
export const holdQueue = owned('queue.hold', (key: QueueKey, editing?: ID) => useQueueHolds.setState({ [key]: editing }))

/* ───────── Tasks ───────── */

/**
 * Sends one of the task's queued messages now (the first when no id is given): a busy agent is
 * stopped first, so the message interrupts it. The rest of the queue waits for the turn it starts.
 */
export const sendQueuedNow = owned('queue.sendNow', async (taskId: ID, id?: ID): Promise<void> => {
  const taken = takeFromQueue(taskId, id)
  if (taken) await interruptWith(taskId, taken)
})

/** Sends a message written in the reply box straight away, interrupting the agent instead of queueing it. */
export const sendNowToAgent = owned('agent.sendNow', (taskId: ID, text: string, attachments: Attachment[] = []): Promise<void> => interruptWith(taskId, queuedMessage(text, attachments)))

async function interruptWith(taskId: ID, message: QueuedMessage): Promise<void> {
  const task = useScop.getState().tasks.find((t) => t.id === taskId)
  if (!task) return
  if (isAgentBusy(task)) await stopAgent(taskId)
  await deliverQueued(taskId, [message])
}

/** Delivers every task queue whose agent's turn is over. */
function deliverReady(state: ScopState, holds: Record<QueueKey, ID | undefined>) {
  for (const { id } of state.tasks.filter((t) => t.queue?.length)) {
    // Read afresh: delivering one queue changes the store, which may already have sent the next.
    const task = useScop.getState().tasks.find((t) => t.id === id)
    if (!task || !canDeliver(task.agent, task.queue, holds[task.id])) continue
    // Out of the queue before anything else happens, so the next store change can't send them twice.
    void deliverQueued(task.id, takeAllFromQueue(task.id))
  }
}

let watching = false

/**
 * Watches the tasks and hands each queue to its agent once its turn ends. Starts after agents
 * cut off by a restart have been resumed, so their queues wait for the resumed turn.
 */
export function startQueueWatching(): void {
  if (watching) return
  watching = true
  deliverReady(useScop.getState(), useQueueHolds.getState())
  useScop.subscribe((state, previous) => {
    if (state.tasks !== previous.tasks) deliverReady(state, useQueueHolds.getState())
  })
  useQueueHolds.subscribe((holds) => deliverReady(useScop.getState(), holds))
}

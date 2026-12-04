import { FINISHED_WITHOUT_REVIEW } from './approval'
import type { ID } from './types'

/**
 * Something a task did that the Delegate tells the user about without being
 * asked: it finished, needs an answer or an OK, or failed. Scop collects these
 * and wakes the Delegate with them, a few at a time.
 */
export type TaskUpdateKind = 'review' | 'question' | 'permission' | 'failed' | 'done'

export interface TaskUpdate {
  taskId: ID
  /** "SCP-12". */
  key: string
  title: string
  kind: TaskUpdateKind
  /** The agent's last message, its question, or the step it wants to run. */
  detail?: string
}

/** Which tasks the Delegate reports on: the ones it filed or was asked to follow (default), every task, or none. */
export const DELEGATE_UPDATE_MODES = ['mine', 'all', 'off'] as const
export type DelegateUpdateMode = (typeof DELEGATE_UPDATE_MODES)[number]

const PHRASES: Record<TaskUpdateKind, string> = {
  review: 'is ready for your review',
  question: 'has a question for you',
  permission: 'is waiting for your OK',
  failed: 'stopped with an error',
  done: 'is done',
}

/** One line per update, for the prompt. */
export function describeUpdate(update: TaskUpdate): string {
  return `${update.key} "${update.title}" ${PHRASES[update.kind]}`
}

/**
 * The update in plain words, without the Delegate: what the browser demo says,
 * and what Scop posts when the Delegate's turn fails.
 */
export function plainUpdates(updates: readonly TaskUpdate[]): string {
  return updates.map(plainUpdate).join(' ')
}

/** "SCP-9 is done." A task finished without review adds what it merged: "SCP-9 is done. Merged `scop/scp-9` into `main`." */
function plainUpdate(update: TaskUpdate): string {
  const finished = update.kind === 'done' && update.detail?.startsWith(FINISHED_WITHOUT_REVIEW) ? update.detail.slice(FINISHED_WITHOUT_REVIEW.length).replace(/^\.\s*/, '') : ''
  return `${update.key} ${PHRASES[update.kind]}.${finished ? ` ${finished}` : ''}`
}

/**
 * Whether telling these updates takes the Delegate, or Scop can post them in plain words itself.
 * A task finished without review needs one sentence of what merged where, and nothing waits on
 * the user, so the Delegate would only repeat `plainUpdates`, at ~13K tokens a turn and a longer
 * session to resume (SCP-87). Anything that waits on the user (a review, a question, an OK, a
 * failure) still goes to the Delegate, and so does everything during setup, where it leads the way.
 */
export function needsDelegate(updates: readonly TaskUpdate[], duringSetup: boolean): boolean {
  return duringSetup || updates.some((update) => update.kind !== 'done')
}

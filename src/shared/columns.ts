import type { ID, Status, ThreadEntry } from './types'

/**
 * Columns with instructions. An agent column (category "active") that carries
 * instructions is a checkpoint: a task stops there on its way to Review, and
 * its agent does what the column asks before it may move on. Checkpoints run in
 * board order, so a board reading Working → QA → Review sends finished work
 * through QA first.
 */

export const hasInstructions = (status: Pick<Status, 'instructions'>): boolean => !!status.instructions?.trim()

export const isCheckpoint = (status: Pick<Status, 'category' | 'instructions'>): boolean =>
  status.category === 'active' && hasInstructions(status)

/**
 * Where a task goes when its agent says it is finished (asks for Review or
 * Done) from `currentId`: the next checkpoint to the right, if there is one.
 * A task whose column isn't on the board starts from the first column.
 */
export function nextCheckpoint(statuses: readonly Status[], currentId: ID | undefined): Status | undefined {
  const index = statuses.findIndex((s) => s.id === currentId)
  return statuses.slice(index + 1).find(isCheckpoint)
}

/**
 * A run's column on the board as it is now. A run starts with a copy of the
 * columns, and the user may edit, move or delete them while it works; a
 * column that is gone hands its place to the nearest one before it that's
 * still there, so the task carries on with the steps after it.
 */
export function placeOnBoard(live: readonly Pick<Status, 'id'>[], started: readonly Pick<Status, 'id'>[], statusId: ID | undefined): ID | undefined {
  const there = (id: ID) => live.some((s) => s.id === id)
  if (!statusId || there(statusId)) return statusId
  const at = started.findIndex((s) => s.id === statusId)
  return started.slice(0, Math.max(at, 0)).findLast((s) => there(s.id))?.id
}

/**
 * The agent column a task works in when the ball comes back to the agent. It
 * stays in the agent column it is in; after you answer a question it goes back
 * to the column it asked from (so a QA question resumes QA); otherwise it
 * starts over in the first agent column and passes every checkpoint again.
 */
export function agentColumnFor(statuses: readonly Status[], task: { statusId: ID; thread: readonly ThreadEntry[] }): Status | undefined {
  const current = statuses.find((s) => s.id === task.statusId)
  if (current?.category === 'active') return current
  const firstAgentColumn = statuses.find((s) => s.category === 'active')
  if (current?.category !== 'input') return firstAgentColumn
  for (let i = task.thread.length - 1; i >= 0; i--) {
    const entry = task.thread[i]
    if (entry.kind !== 'status' || entry.to !== current.id) continue
    const from = statuses.find((s) => s.id === entry.from)
    return from?.category === 'active' ? from : firstAgentColumn
  }
  return firstAgentColumn
}

/** What the agent is told when its task enters a checkpoint, as a tool reply or the turn's prompt. */
export function checkpointBrief(status: Pick<Status, 'name' | 'instructions'>): string {
  return [
    `The task is now in the "${status.name}" column. Before it can move on, do what this column asks:`,
    '',
    status.instructions!.trim(),
    '',
    `If a check fails, fix the problem and check again. When every point holds, call \`scop_update_status\` with category "review" and a note saying how you met each one. If you can't meet one without the user, ask with category "input".`,
  ].join('\n')
}

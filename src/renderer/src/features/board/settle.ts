import type { ID } from '@shared/types'

/** Task id → the status (column) it shows in. */
export type Placement = Record<ID, ID>

/**
 * Where each card shows on the board. Cards move only when the ball changes
 * hands, and never out from under the user: a card they point at, reached with
 * the keyboard or are typing a reply in keeps its column until they let go of it.
 * Moves the user makes directly (dragging, the status picker) apply at once.
 * Pure.
 *
 * @param actual   every task's real status
 * @param shown    what the board showed last time
 * @param engaged  cards the user is interacting with
 * @param direct   task id → the status the user just moved it to by hand
 * @param columns  the columns on screen
 */
export function settle(actual: Placement, shown: Placement, engaged: ReadonlySet<ID>, direct: ReadonlyMap<ID, ID>, columns: ReadonlySet<ID>): Placement {
  const next: Placement = {}
  for (const [taskId, statusId] of Object.entries(actual)) {
    const before = shown[taskId]
    const hold = before !== undefined && before !== statusId && engaged.has(taskId) && direct.get(taskId) !== statusId && columns.has(before)
    next[taskId] = hold ? before : statusId
  }
  return next
}

/** Cards held in a column they no longer belong to: task id → where they are going. */
export function pendingMoves(actual: Placement, shown: Placement): Map<ID, ID> {
  return new Map(Object.entries(actual).filter(([taskId, statusId]) => shown[taskId] !== statusId))
}

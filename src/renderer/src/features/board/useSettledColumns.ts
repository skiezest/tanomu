import { useEffect, useMemo } from 'react'
import type { ID, Status, Task } from '@shared/types'
import { useScop } from '@/state/store'
import { moveToColumn } from './agentActions'
import { useBoard } from './boardStore'
import { pendingMoves, settle, type Placement } from './settle'
import type { Columns } from './useBoardDnd'

/** Task id → the status the user just moved it to by hand (drag, status picker). Those moves are never held. */
const byHand = new Map<ID, ID>()

/** What the board showed last, kept outside the component so a remount (layout change, project switch back) doesn't lose a hold. */
const shown: { current: Placement } = { current: {} }

/** Changes a task's status as a direct move on the board: the card goes at once, even under the pointer. */
export function moveByHand(taskId: ID, statusId: ID) {
  moveToColumn(taskId, statusId, () => {
    byHand.set(taskId, statusId)
    useScop.getState().setTaskStatus(taskId, statusId, 'user')
  })
}

/** The cards the user is interacting with: pointed at, reached with the keyboard, or being replied to. */
function useEngaged(): ReadonlySet<ID> {
  const hovered = useBoard((s) => s.hoveredTaskId)
  const replying = useBoard((s) => s.replyingTaskId)
  const keyboard = useBoard((s) => s.keyboardFocus)
  const focused = useScop((s) => s.focusedTaskId)
  return useMemo(
    () => new Set([hovered, replying, keyboard ? focused : undefined].filter((id): id is ID => !!id)),
    [hovered, replying, keyboard, focused],
  )
}

/**
 * The board's columns as shown: each card in its status's column, except cards
 * the user is engaged with, which wait (with a "Moving to …" note) until let go.
 */
export function useSettledColumns(tasks: Task[], statuses: Status[]): { columns: Columns; pending: Map<ID, ID> } {
  const engaged = useEngaged()

  const result = useMemo(() => {
    const actual: Placement = Object.fromEntries(tasks.map((t) => [t.id, t.statusId]))
    const placement = settle(actual, shown.current, engaged, byHand, new Set(statuses.map((s) => s.id)))
    const columns: Columns = Object.fromEntries(
      statuses.map((status) => [
        status.id,
        tasks
          .filter((t) => placement[t.id] === status.id)
          .sort((a, b) => a.rank - b.rank)
          .map((t) => t.id),
      ]),
    )
    return { placement, columns, pending: pendingMoves(actual, placement) }
  }, [tasks, statuses, engaged])

  useEffect(() => {
    shown.current = { ...shown.current, ...result.placement }
    for (const [taskId, statusId] of byHand) if (result.placement[taskId] === statusId) byHand.delete(taskId)
  }, [result.placement])

  return { columns: result.columns, pending: result.pending }
}

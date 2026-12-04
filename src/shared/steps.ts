import { columnKey, withCheckpoints } from './process'
import type { ID, Status } from './types'

/**
 * Editing the board's process by hand. A step is an agent column with
 * instructions (a checkpoint, see columns.ts); these keep the columns in a
 * sensible order as steps are added, moved and deleted, from the board or
 * from Settings.
 */

/**
 * Where a new step goes: right after `after` when that is an agent column, so
 * it runs next; otherwise after the last agent column, before Needs you and
 * Review, where finished work passes it.
 */
export function insertStep(statuses: readonly Status[], step: Status, after?: ID): Status[] {
  const at = statuses.findIndex((s) => s.id === after)
  if (at >= 0 && statuses[at].category === 'active') return [...statuses.slice(0, at + 1), step, ...statuses.slice(at + 1)]
  return withCheckpoints(statuses, [step])
}

/** A name no column has yet: "New step", then "New step 2"… */
export function freshName(statuses: readonly Pick<Status, 'name'>[], base = 'New step'): string {
  const taken = new Set(statuses.map((s) => columnKey(s.name)))
  let name = base
  for (let n = 2; taken.has(columnKey(name)); n++) name = `${base} ${n}`
  return name
}

/** The columns with one moved `by` places (−1 left, +1 right). Unchanged when it would leave the board. */
export function moveColumn(statuses: readonly Status[], id: ID, by: number): Status[] {
  const from = statuses.findIndex((s) => s.id === id)
  const to = from + by
  if (from < 0 || to < 0 || to >= statuses.length || by === 0) return [...statuses]
  const next = [...statuses]
  const [moved] = next.splice(from, 1)
  next.splice(to, 0, moved)
  return next
}

/**
 * Where a deleted column's tasks go: the first other column of the same kind
 * (a step's tasks go back to Working), else its neighbour on the left, else on
 * the right. None when it is the board's only column, which can't be deleted.
 */
export function fallbackColumn(statuses: readonly Status[], id: ID): Status | undefined {
  const at = statuses.findIndex((s) => s.id === id)
  if (at < 0) return undefined
  const others = statuses.filter((s) => s.id !== id)
  return others.find((s) => s.category === statuses[at].category) ?? statuses[at - 1] ?? statuses[at + 1]
}

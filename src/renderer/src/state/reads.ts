import type { ContextRead } from '@shared/types'

/** How many reads a task keeps; the oldest go first. */
export const MAX_READS = 300

/** Adds new reads to a task's list: a file read again moves to the end with its new time. */
export function mergeReads(existing: readonly ContextRead[] = [], incoming: readonly ContextRead[], cap = MAX_READS): ContextRead[] {
  const fresh = new Set(incoming.map((read) => read.path))
  return [...existing.filter((read) => !fresh.has(read.path)), ...incoming].slice(-cap)
}

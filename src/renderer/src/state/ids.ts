import { nanoid } from 'nanoid'

export const newId = () => nanoid(12)
export const now = () => new Date().toISOString()

/** Rank between two neighbours for manual ordering (fractional indexing). */
export function rankBetween(before?: number, after?: number): number {
  if (before === undefined && after === undefined) return 1000
  if (before === undefined) return after! - 1000
  if (after === undefined) return before + 1000
  return (before + after) / 2
}

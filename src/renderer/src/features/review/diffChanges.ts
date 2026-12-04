import type { DiffHunk, DiffLine, FileDiff } from '@shared/review'

/**
 * What changed between two versions of a file's diff, for the live review: the
 * lines that are new since the last look get a brief highlight. Pure.
 */

export const lineKey = (line: Pick<DiffLine, 'kind' | 'text'>) => `${line.kind}\u0000${line.text}`

/** Keys of lines in `next` that weren't in `prev` (by kind and text, so moved lines don't count). */
export function freshLines(prev: Pick<FileDiff, 'hunks'> | undefined, next: Pick<FileDiff, 'hunks'>): Set<string> {
  const fresh = new Set<string>()
  if (!prev) return fresh
  const before = new Map<string, number>()
  for (const line of allLines(prev)) before.set(lineKey(line), (before.get(lineKey(line)) ?? 0) + 1)
  for (const line of allLines(next)) {
    if (line.kind === 'context') continue
    const key = lineKey(line)
    const left = before.get(key) ?? 0
    if (left > 0) before.set(key, left - 1)
    else fresh.add(key)
  }
  return fresh
}

const allLines = (diff: Pick<FileDiff, 'hunks'>) => diff.hunks.flatMap((hunk: DiffHunk) => hunk.lines)

/** Rows for a side-by-side view: deletions paired with the additions that replace them. */
export interface SplitRow {
  left?: DiffLine
  right?: DiffLine
}

export function splitRows(hunk: DiffHunk): SplitRow[] {
  const rows: SplitRow[] = []
  let dels: DiffLine[] = []
  let adds: DiffLine[] = []
  const flush = () => {
    for (let i = 0; i < Math.max(dels.length, adds.length); i++) rows.push({ left: dels[i], right: adds[i] })
    dels = []
    adds = []
  }
  for (const line of hunk.lines) {
    if (line.kind === 'del') {
      if (adds.length) flush()
      dels.push(line)
    } else if (line.kind === 'add') adds.push(line)
    else {
      flush()
      rows.push({ left: line, right: line })
    }
  }
  flush()
  return rows
}

import type { DiffLine, FileDiff } from '@shared/review'
import type { ReviewComment } from '@shared/types'
import { splitRows } from './diffChanges'

/**
 * The focused line of a review, moved with ↑/↓ and grown into a range with
 * ⇧↑/⇧↓, so C can comment on exactly those lines without the mouse. The rows
 * it stops on follow the diff as drawn: one per line in the unified view, one
 * per row of cells side by side. Pure.
 */

export type Side = ReviewComment['side']

/** A line you can comment on: deletions on the old side, everything else on the new. */
export interface Spot {
  side: Side
  no: number
}

export const spotOf = (line: DiffLine): Spot => (line.kind === 'del' ? { side: 'old', no: line.oldNo! } : { side: 'new', no: line.newNo! })

/** The focused line, and the line a ⇧-range started from (the same line when there is no range). */
export interface LineCursor extends Spot {
  path: string
  anchor: number
}

/** A row the cursor stops on: its file and hunk, its one or two lines, and whether it changes anything. */
export interface LineRow {
  path: string
  hunk: number
  spots: Spot[]
  changed: boolean
}

export interface RowSource {
  path: string
  diff?: Pick<FileDiff, 'hunks' | 'tooLarge'>
  folded?: boolean
}

/** Every row the cursor can stop on, in reading order. Folded files and diffs not loaded are skipped. */
export function lineRows(files: RowSource[], layout: 'unified' | 'split'): LineRow[] {
  const rows: LineRow[] = []
  for (const { path, diff, folded } of files) {
    if (folded || !diff || diff.tooLarge) continue
    diff.hunks.forEach((hunk, index) => {
      if (layout === 'unified') {
        for (const line of hunk.lines) rows.push({ path, hunk: index, spots: [spotOf(line)], changed: line.kind !== 'context' })
        return
      }
      for (const { left, right } of splitRows(hunk)) {
        // A context row shows the same line in both cells: one stop.
        const spots = left && right && left === right ? [spotOf(right)] : [left, right].filter((l): l is DiffLine => !!l).map(spotOf)
        rows.push({ path, hunk: index, spots, changed: [left, right].some((l) => l && l.kind !== 'context') })
      }
    })
  }
  return rows
}

const has = (row: LineRow, spot: Spot) => row.spots.some((s) => s.side === spot.side && s.no === spot.no)

/** Where the cursor's moving end is among the rows; -1 when its line is gone (a reload, a fold). */
export const rowOf = (rows: LineRow[], cursor: Pick<LineCursor, 'path' | 'side' | 'no'>) => rows.findIndex((row) => row.path === cursor.path && has(row, cursor))

/** The cursor on a row: on the same side as before when the row has a line there. */
const onRow = (row: LineRow, side: Side): LineCursor => {
  const spot = row.spots.find((s) => s.side === side) ?? row.spots.find((s) => s.side === 'new') ?? row.spots[0]
  return { path: row.path, side: spot.side, no: spot.no, anchor: spot.no }
}

/** ↑/↓: the next or previous row, as a single line. Stays put at either end; undefined when the cursor's line is gone. */
export function stepCursor(rows: LineRow[], cursor: LineCursor, delta: 1 | -1): LineCursor | undefined {
  const at = rowOf(rows, cursor)
  if (at === -1) return undefined
  const row = rows[at + delta]
  return row ? onRow(row, cursor.side) : { ...cursor, anchor: cursor.no }
}

/**
 * ⇧↑/⇧↓: the range grows (or shrinks) by the next line on the same side of the
 * same file. It stops at a gap between hunks, since a comment is on lines that
 * read one after another.
 */
export function extendCursor(rows: LineRow[], cursor: LineCursor, delta: 1 | -1): LineCursor | undefined {
  const at = rowOf(rows, cursor)
  if (at === -1) return undefined
  for (let i = at + delta; i >= 0 && i < rows.length && rows[i].path === cursor.path; i += delta) {
    const spot = rows[i].spots.find((s) => s.side === cursor.side)
    if (!spot) continue
    return spot.no === cursor.no + delta ? { ...cursor, no: spot.no } : cursor
  }
  return cursor
}

/** ←/→ in the split view: the other cell of the same row, when it has a line. */
export function switchSide(rows: LineRow[], cursor: LineCursor, side: Side): LineCursor {
  const row = rows[rowOf(rows, cursor)]
  const spot = row?.spots.find((s) => s.side === side)
  return spot && spot.side !== cursor.side ? { path: cursor.path, side: spot.side, no: spot.no, anchor: spot.no } : cursor
}

/** The lines the cursor covers, low to high. */
export const cursorRange = (cursor: LineCursor) => ({ side: cursor.side, startLine: Math.min(cursor.anchor, cursor.no), endLine: Math.max(cursor.anchor, cursor.no) })

/** Where C lands in a hunk with no focused line: its first run of changed lines, on the new side when it adds any. */
export function firstChangeRun(lines: DiffLine[]): { side: Side; startLine: number; endLine: number } | undefined {
  const changed = lines.filter((l) => l.kind !== 'context')
  const added = changed.filter((l) => l.kind === 'add')
  const side: Side = added.length ? 'new' : 'old'
  const numbers = (added.length ? added : changed).map((l) => (side === 'new' ? l.newNo! : l.oldNo!))
  if (!numbers.length) return undefined
  let end = numbers[0]
  while (numbers.includes(end + 1)) end++
  return { side, startLine: numbers[0], endLine: end }
}

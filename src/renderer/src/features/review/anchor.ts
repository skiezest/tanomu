import type { FileDiff } from '@shared/review'
import type { ReviewComment } from '@shared/types'

/**
 * Keeping comments on the code they were written about. A comment remembers its
 * lines' text; after an edit it is found again by that text, at the match
 * nearest its old position, among the lines the diff shows on its side. Pure.
 */

export interface NumberedLine {
  no: number
  text: string
}

/** The lines a diff shows on one side, in order and without duplicates. */
export function sideLines(diff: Pick<FileDiff, 'hunks'>, side: ReviewComment['side']): NumberedLine[] {
  const lines: NumberedLine[] = []
  for (const hunk of diff.hunks) {
    for (const line of hunk.lines) {
      const no = side === 'new' ? line.newNo : line.kind === 'del' ? line.oldNo : undefined
      if (no !== undefined) lines.push({ no, text: line.text })
    }
  }
  return lines
}

const same = (a: string, b: string) => a.trimEnd() === b.trimEnd()

/**
 * Where the comment's lines are now: the run of consecutive lines matching its
 * anchor that starts closest to where it was. Undefined when they're gone.
 */
export function reanchor(comment: Pick<ReviewComment, 'startLine' | 'anchor'>, lines: NumberedLine[]): { startLine: number; endLine: number } | undefined {
  const { anchor } = comment
  if (!anchor.length) return undefined
  let best: number | undefined
  for (let i = 0; i + anchor.length <= lines.length; i++) {
    let match = true
    for (let j = 0; j < anchor.length && match; j++) {
      const line = lines[i + j]
      match = same(line.text, anchor[j]) && (j === 0 || line.no === lines[i + j - 1].no + 1)
    }
    if (match && (best === undefined || Math.abs(lines[i].no - comment.startLine) < Math.abs(best - comment.startLine))) best = lines[i].no
  }
  return best === undefined ? undefined : { startLine: best, endLine: best + anchor.length - 1 }
}

/** The text of lines start..end on a side of the diff, for a new comment's anchor. */
export function anchorText(lines: NumberedLine[], startLine: number, endLine: number): string[] {
  return lines.filter((l) => l.no >= startLine && l.no <= endLine).map((l) => l.text)
}

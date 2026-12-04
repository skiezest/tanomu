import type { DiffHunk, DiffLine } from '@shared/review'

/**
 * A line diff for the browser demo's review, so its sample files can change
 * live and still show real hunks: longest common subsequence over lines, then
 * hunks with three lines of context, like git. Fine for demo-sized files.
 */
export function lineDiff(before: string, after: string, context = 3): DiffHunk[] {
  const a = before ? before.replace(/\n$/, '').split('\n') : []
  const b = after ? after.replace(/\n$/, '').split('\n') : []
  const lcs: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0))
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1])
  }

  const lines: DiffLine[] = []
  let i = 0
  let j = 0
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) lines.push({ kind: 'context', oldNo: ++i, newNo: ++j, text: a[i - 1] })
    else if (j < b.length && (i === a.length || lcs[i][j + 1] >= lcs[i + 1][j])) lines.push({ kind: 'add', newNo: ++j, text: b[j - 1] })
    else lines.push({ kind: 'del', oldNo: ++i, text: a[i - 1] })
  }

  // Keep changed lines and `context` lines around them; split where the gap is wider.
  const keep = lines.map(() => false)
  lines.forEach((line, index) => {
    if (line.kind === 'context') return
    for (let k = Math.max(0, index - context); k <= Math.min(lines.length - 1, index + context); k++) keep[k] = true
  })
  const hunks: DiffHunk[] = []
  let current: DiffLine[] = []
  const close = () => {
    if (!current.length) return
    const first = current[0]
    const olds = current.filter((l) => l.kind !== 'add')
    const news = current.filter((l) => l.kind !== 'del')
    hunks.push({
      oldStart: olds[0]?.oldNo ?? (first.newNo ?? 1) - 1,
      oldLines: olds.length,
      newStart: news[0]?.newNo ?? (first.oldNo ?? 1) - 1,
      newLines: news.length,
      lines: current,
    })
    current = []
  }
  lines.forEach((line, index) => (keep[index] ? current.push(line) : close()))
  close()
  return hunks
}

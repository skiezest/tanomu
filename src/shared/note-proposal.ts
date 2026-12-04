import type { NoteEdit } from './types'

/**
 * Pure helpers for agents' note proposals: applying find-and-replace edits to a
 * note, and a line diff to show the change. Shared by the main process (which
 * builds a proposal from the agent's tool call), the web demo and the UI.
 */

export type ApplyResult = { ok: true; content: string } | { ok: false; problem: string }

/** Applies edits in order. Each `find` must occur exactly once in the text as it stands. */
export function applyEdits(content: string, edits: readonly NoteEdit[]): ApplyResult {
  let text = content
  for (const { find, replace } of edits) {
    if (!find) return { ok: false, problem: 'An edit has an empty "find".' }
    const at = text.indexOf(find)
    if (at < 0) return { ok: false, problem: `"${preview(find)}" is not in the note.` }
    if (text.indexOf(find, at + 1) >= 0) return { ok: false, problem: `"${preview(find)}" occurs more than once; include more of the line.` }
    text = text.slice(0, at) + replace + text.slice(at + find.length)
  }
  return { ok: true, content: text }
}

/**
 * What accepting a proposal writes, given the note as it is now. Unchanged since
 * the proposal: its `after`. Changed: the edits re-applied, or a conflict when the
 * proposal replaced the whole note (or the edits no longer fit).
 */
export function resolveProposal(current: string | undefined, proposal: { before: string; after: string; edits?: readonly NoteEdit[] }): ApplyResult {
  const now = current ?? ''
  if (now === proposal.before) return { ok: true, content: proposal.after }
  if (now === proposal.after) return { ok: true, content: now }
  if (proposal.edits?.length && current !== undefined) {
    const applied = applyEdits(now, proposal.edits)
    if (applied.ok) return applied
  }
  return { ok: false, problem: 'The note changed since the agent proposed this.' }
}

export type DiffLine = { op: 'same' | 'add' | 'del'; text: string }

/** Line diff (longest common subsequence). Notes are small; inputs beyond the cap fall back to replace-all. */
export function lineDiff(before: string, after: string, cap = 2000): DiffLine[] {
  const a = splitLines(before)
  const b = splitLines(after)
  if (a.length * b.length > cap * cap) return [...a.map((text) => ({ op: 'del' as const, text })), ...b.map((text) => ({ op: 'add' as const, text }))]

  // Trim the common head and tail so the table only covers what changed.
  let head = 0
  while (head < a.length && head < b.length && a[head] === b[head]) head++
  let tail = 0
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++
  const x = a.slice(head, a.length - tail)
  const y = b.slice(head, b.length - tail)

  const table: number[][] = Array.from({ length: x.length + 1 }, () => new Array<number>(y.length + 1).fill(0))
  for (let i = x.length - 1; i >= 0; i--) {
    for (let j = y.length - 1; j >= 0; j--) table[i][j] = x[i] === y[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1])
  }
  const middle: DiffLine[] = []
  let i = 0
  let j = 0
  while (i < x.length && j < y.length) {
    if (x[i] === y[j]) {
      middle.push({ op: 'same', text: x[i] })
      i++
      j++
    } else if (table[i + 1][j] >= table[i][j + 1]) middle.push({ op: 'del', text: x[i++] })
    else middle.push({ op: 'add', text: y[j++] })
  }
  while (i < x.length) middle.push({ op: 'del', text: x[i++] })
  while (j < y.length) middle.push({ op: 'add', text: y[j++] })

  const same = (text: string) => ({ op: 'same' as const, text })
  return [...a.slice(0, head).map(same), ...middle, ...a.slice(a.length - tail).map(same)]
}

export type DiffRow = DiffLine | { op: 'skip'; count: number }

/** Keeps `context` unchanged lines around each change and folds the rest into "skip" rows. */
export function foldDiff(lines: readonly DiffLine[], context = 2): DiffRow[] {
  const keep = lines.map(() => false)
  lines.forEach((line, index) => {
    if (line.op === 'same') return
    for (let k = Math.max(0, index - context); k <= Math.min(lines.length - 1, index + context); k++) keep[k] = true
  })
  const rows: DiffRow[] = []
  let skipped = 0
  lines.forEach((line, index) => {
    if (keep[index]) {
      if (skipped) rows.push({ op: 'skip', count: skipped })
      skipped = 0
      rows.push(line)
    } else skipped++
  })
  if (skipped) rows.push({ op: 'skip', count: skipped })
  return rows
}

/** Lines added and removed, for a one-line summary ("+4 −1"). */
export function diffStats(lines: readonly DiffLine[]): { added: number; removed: number } {
  return { added: lines.filter((l) => l.op === 'add').length, removed: lines.filter((l) => l.op === 'del').length }
}

function splitLines(text: string): string[] {
  if (!text) return []
  const lines = text.split('\n')
  if (lines.at(-1) === '') lines.pop()
  return lines
}

const preview = (text: string) => (text.length > 40 ? `${text.slice(0, 39)}…` : text).replace(/\n/g, '⏎')

import type { DiffHunk, DiffLine } from '@shared/review'
import type { Token } from './highlight'

/**
 * Word-level emphasis inside a changed line: a deleted line and the added line
 * that replaces it share a prefix and a suffix, and what sits between is the
 * actual edit. Snapped to whole words so a rename reads as one span. Pure.
 */

/** Character offsets into a line's text, end exclusive. */
export interface Span {
  start: number
  end: number
}

const WORDISH = /[A-Za-z0-9_$]/
const wordy = (ch: string | undefined) => !!ch && WORDISH.test(ch)

/** Below this many shared, non-indent characters the lines are a rewrite, not an edit: no emphasis. */
const MIN_SHARED = 3

export function changedSpans(before: string, after: string): { old: Span; new: Span } | undefined {
  const max = Math.min(before.length, after.length)
  let start = 0
  while (start < max && before[start] === after[start]) start++
  let end = 0
  while (end < max - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end++

  while (start > 0 && wordy(before[start - 1]) && (wordy(before[start]) || wordy(after[start]))) start--
  const tail = (text: string, offset: number) => text[text.length - 1 - offset]
  while (end > 0 && wordy(tail(before, end - 1)) && (wordy(tail(before, end)) || wordy(tail(after, end)))) end--

  const indent = before.length - before.trimStart().length
  if (start + end - Math.min(start, indent) < MIN_SHARED) return undefined
  const old = { start, end: before.length - end }
  const next = { start, end: after.length - end }
  if (old.start >= old.end && next.start >= next.end) return undefined
  return { old, new: next }
}

const cache = new WeakMap<DiffHunk, Map<DiffLine, Span>>()

/** The edited span of each paired deletion and addition in a hunk. */
export function hunkWordSpans(hunk: DiffHunk): Map<DiffLine, Span> {
  const cached = cache.get(hunk)
  if (cached) return cached
  const spans = new Map<DiffLine, Span>()
  // Within each run of changed lines, the nth deletion pairs with the nth addition, whichever order they come in.
  let dels: DiffLine[] = []
  let adds: DiffLine[] = []
  const pair = () => {
    for (let i = 0; i < Math.min(dels.length, adds.length); i++) {
      const found = changedSpans(dels[i].text, adds[i].text)
      if (!found) continue
      if (found.old.start < found.old.end) spans.set(dels[i], found.old)
      if (found.new.start < found.new.end) spans.set(adds[i], found.new)
    }
    dels = []
    adds = []
  }
  for (const line of hunk.lines) {
    if (line.kind === 'del') dels.push(line)
    else if (line.kind === 'add') adds.push(line)
    else pair()
  }
  pair()
  cache.set(hunk, spans)
  return spans
}

export type MarkedToken = Token & { changed?: boolean }

/** Cuts highlighted tokens at a span's edges so the span can be marked. */
export function markSpan(tokens: Token[], span: Span | undefined): MarkedToken[] {
  if (!span) return tokens
  const out: MarkedToken[] = []
  let at = 0
  for (const token of tokens) {
    const from = at
    const to = at + token.text.length
    at = to
    const cuts = [from, Math.min(Math.max(span.start, from), to), Math.min(Math.max(span.end, from), to), to]
    for (let i = 0; i < 3; i++) {
      if (cuts[i] >= cuts[i + 1]) continue
      out.push({ kind: token.kind, text: token.text.slice(cuts[i] - from, cuts[i + 1] - from), changed: i === 1 || undefined })
    }
  }
  return out
}

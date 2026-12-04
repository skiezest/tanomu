/**
 * Live updates must never move what you're reading. Before new diffs render,
 * the first line in view is remembered (file, text, number, offset); after,
 * the scroll position is corrected so that line sits where it was, even when
 * lines above it were added or removed. The browser's own scroll anchoring is
 * off for the diff pane (CSS overflow-anchor: none) so the two don't fight.
 */

interface Anchor {
  path: string
  text: string
  no: number
  offset: number
}

let pending: Anchor | undefined

const scroller = () => document.querySelector<HTMLElement>('.review-diff__scroll')

/** Remembers the first visible diff line. Call right before the store changes. */
export function captureScrollAnchor(): void {
  const pane = scroller()
  if (!pane || pane.scrollTop === 0) {
    pending = undefined
    return
  }
  const top = pane.getBoundingClientRect().top
  for (const row of pane.querySelectorAll<HTMLElement>('[data-line]')) {
    const box = row.getBoundingClientRect()
    if (box.bottom <= top) continue
    pending = { path: row.dataset.path!, text: row.dataset.text ?? '', no: Number(row.dataset.line), offset: box.top - top }
    return
  }
  pending = undefined
}

/** Puts the remembered line back where it was. Call in a layout effect after the update rendered. */
export function restoreScrollAnchor(): void {
  const pane = scroller()
  const anchor = pending
  pending = undefined
  if (!pane || !anchor) return
  const rows = [...pane.querySelectorAll<HTMLElement>(`[data-line][data-path="${CSS.escape(anchor.path)}"]`)]
  const same = rows.filter((row) => (row.dataset.text ?? '') === anchor.text)
  const candidates = same.length ? same : rows
  if (!candidates.length) return
  const row = candidates.reduce((best, r) => (Math.abs(Number(r.dataset.line) - anchor.no) < Math.abs(Number(best.dataset.line) - anchor.no) ? r : best))
  const delta = row.getBoundingClientRect().top - pane.getBoundingClientRect().top - anchor.offset
  if (Math.abs(delta) > 0.5) pane.scrollTop += delta
}

/** Until this time (performance.now()), scrolling doesn't move the selected file: a move made on purpose wins. */
export const scrollSpy = { holdUntil: 0 }

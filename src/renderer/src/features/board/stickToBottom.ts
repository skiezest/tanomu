/**
 * How a conversation scrolls: it opens at its latest message, and stays there while
 * new messages arrive, as long as the reader was at the bottom. Scrolling up to read
 * history releases it; coming back down pins it again.
 *
 * Kept apart from React and the DOM so the rules can be tested.
 */

/** The bits of a scroll container this needs (an HTMLElement fits). */
export interface ScrollBox {
  scrollTop: number
  readonly scrollHeight: number
  readonly clientHeight: number
  scrollTo(options: { top: number; behavior: 'auto' | 'smooth' }): void
}

/** Within this distance of the end, the reader counts as at the bottom. */
export const NEAR_BOTTOM = 120

/**
 * For this long after opening, growth (late images, folding reports, the page's own
 * first layout) snaps to the end without animating, so the page settles at its latest
 * message instead of visibly scrolling there.
 */
export const SETTLE_MS = 1000

interface Options {
  /** The reader asked for reduced motion: never animate the scroll. */
  reduced: () => boolean
  now?: () => number
}

export interface StickToBottom {
  /** The container scrolled, by the reader or by us. */
  onScroll(): void
  /** The content changed size. */
  onResize(): void
  readonly pinned: boolean
}

export const distanceFromBottom = (box: ScrollBox) => box.scrollHeight - box.scrollTop - box.clientHeight

/** Starts at the bottom right away and keeps the container there while it's pinned. */
export function stickToBottom(box: ScrollBox, { reduced, now = () => performance.now() }: Options): StickToBottom {
  const openedAt = now()
  let pinned = true
  const snap = () => {
    box.scrollTop = box.scrollHeight
  }
  snap()
  let lastTop = box.scrollTop
  const nearBottom = () => distanceFromBottom(box) < NEAR_BOTTOM
  return {
    // Only scrolling up can unpin, so our own smooth scrolls never release it halfway.
    onScroll() {
      pinned = box.scrollTop < lastTop ? nearBottom() : pinned || nearBottom()
      lastTop = box.scrollTop
    },
    onResize() {
      if (!pinned || distanceFromBottom(box) <= 0.5) return
      if (now() - openedAt < SETTLE_MS || reduced()) snap()
      else box.scrollTo({ top: box.scrollHeight, behavior: 'smooth' })
      lastTop = box.scrollTop
    },
    get pinned() {
      return pinned
    },
  }
}

/** Takes a container to its end on request (you sent something, the "Latest activity" pill), animated unless motion is reduced. */
export function scrollToEnd(box: ScrollBox | null | undefined, reduced: boolean): void {
  box?.scrollTo({ top: box.scrollHeight, behavior: reduced ? 'auto' : 'smooth' })
}

/** Whether the reader asked for reduced motion, read when it's needed rather than once. */
export const prefersReducedMotion = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

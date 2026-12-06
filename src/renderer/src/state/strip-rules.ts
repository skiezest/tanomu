/**
 * The maps screen's columns sit in one fixed order: the sidebar (the notes), the note, the graph and the docked
 * Delegate. When the window has room for all four they all show. When it doesn't, the two ends take turns instead
 * of everything being squeezed: the columns slide one way or the other, and the one that's out of view waits at
 * its edge, a little of it peeking in, and leans further in under the pointer; click or pull it. Nothing new to learn: ⌘\ and ⌘J, which show the sidebar and the
 * Delegate, slide to them when they're waiting at an edge. The view only moves when you ask for something.
 * See knowledge/design/sliding-columns.md.
 */
export type StripEnd = 'sidebar' | 'delegate'

export interface StripState {
  /** Four columns are open and the window has no room for all of them. */
  active: boolean
  /** Which end is in view while it's active: the one you asked for last. */
  end: StripEnd
}

export const STRIP = {
  /** Room the note and the graph need between the two ends for all four columns to show (a 1,600px window, about). */
  room: 900,
  /** The docked Delegate's width when it hasn't been measured. */
  dock: 380,
  /** The window's inset at both sides and the gaps between the four columns. */
  chrome: 2 * 4 + 3 * 8,
} as const

export interface StripColumns {
  /** The sidebar is chosen open (⌘\). */
  sidebar: boolean
  /** A map is open with its graph beside the note. */
  graph: boolean
  /** The Delegate is open and docked. */
  delegate: boolean
}

/** Whether the ends take turns: all four columns open, and too little left between the ends for the note and the graph. */
export function needsStrip(columns: StripColumns, width: { body: number; sidebar: number; dock: number }): boolean {
  if (!columns.sidebar || !columns.graph || !columns.delegate || width.body <= 0) return false
  return width.body - width.sidebar - width.dock - STRIP.chrome < STRIP.room
}

/** Which column waits at an edge right now, if any. */
export function parkedEnd({ active, end }: StripState): StripEnd | undefined {
  if (!active) return undefined
  return end === 'sidebar' ? 'delegate' : 'sidebar'
}


/** How far a waiting column leans in further as you pull its edge: 1:1 at first, then it resists, the way an edge rubber-bands. */
export function lipStretch(pulled: number, limit = 40): number {
  if (pulled <= 0) return 0
  return limit * (1 - 1 / (pulled / limit + 1))
}

/** Scroll-view deceleration per millisecond (UIScrollView's normal rate), for where a flick would come to rest. */
const DECELERATION = 0.998

/**
 * Letting go of a pulled edge: it slides the columns over when the pull, carried on by its speed (px/ms, inward
 * positive), would come to rest past `threshold`; otherwise it settles back. A quick flick counts as much as a long pull.
 */
export function pullSlides(pulled: number, velocity: number, threshold = 32): boolean {
  const projected = pulled + (velocity * DECELERATION) / (1 - DECELERATION)
  return projected > threshold
}

import { duration } from './motion'

/**
 * Panels snap to new sizes; while `root` has `data-sliding`, a flex-grow transition makes that a slide. This sets it
 * and calls `settled` once the slide ends, so a column that keeps its width meanwhile lets go only when its panel is
 * still: on the panels' own transitionend, or after twice the slide's duration when none runs (reduced motion,
 * nothing moved, a page in the background). `seconds` is the slide's duration (--duration-normal unless the CSS gives
 * it another). Returns a function that settles it now, for an effect's cleanup.
 */
export function slidePanels(root: HTMLElement | null, settled: () => void, seconds = duration.normal): () => void {
  let done = false
  let timer = 0
  const settle = () => {
    if (done) return
    done = true
    window.clearTimeout(timer)
    root?.removeEventListener('transitionend', onEnd)
    root?.removeAttribute('data-sliding')
    settled()
  }
  // Only this root's panels: a nested group sliding on its own (the maps' sidebar) has its own data-sliding.
  const onEnd = (event: TransitionEvent) => {
    if (event.propertyName === 'flex-grow' && (event.target as Element).parentElement?.closest('[data-sliding]') === root) settle()
  }
  root?.setAttribute('data-sliding', '')
  root?.addEventListener('transitionend', onEnd)
  timer = window.setTimeout(settle, seconds * 1000 * 2)
  return settle
}

/*
 * The maps' sliding columns (knowledge/design/sliding-columns.md). A column waiting at an edge, or sliding between
 * there and its panel, is drawn out of its panel, and its panel stays collapsed the whole time: a lane holds its room
 * instead, `data-lane` on `lane`, which the CSS turns into padding ('peek' while it waits, 'full' as it comes in). So
 * a slide is CSS transitions only, and the panels change size once, at an end of it where nothing moves; a panel
 * resized mid-slide would be re-sized by its group on every frame the group's width changes, restarting its own
 * transition each time.
 */

/**
 * The column goes out to wait at the edge, its panel collapsing at the same moment. `fromPanel` when it was in its
 * panel: the lane takes the panel's room at once, before narrowing to the peek. `animate` false (on mount) puts it
 * straight at the peek.
 */
export function laneToPeek(lane: HTMLElement, fromPanel: boolean, animate = true): void {
  if (fromPanel || !animate) {
    lane.setAttribute('data-lane-jump', '')
    lane.setAttribute('data-lane', animate ? 'full' : 'peek')
    // Taken now, with no transition, so the narrowing below starts from it.
    void getComputedStyle(lane).paddingLeft
    lane.removeAttribute('data-lane-jump')
  }
  lane.setAttribute('data-lane', 'peek')
}

/**
 * The column comes in from the edge: the lane widens to the column's full room, then goes, and `settle` gives its
 * panel that room in the same frame (the panel's library redraws it before the next paint). Returns a cancel, for an effect's cleanup; a cancelled lane stays as it
 * is, for whatever comes next to carry on from.
 */
export function laneToPanel(lane: HTMLElement, settle: () => void, seconds = duration.slide): () => void {
  lane.setAttribute('data-lane', 'full')
  const timer = window.setTimeout(() => {
    // The lane goes at once, with no transition, and then the panel takes the room: its group sizes it against its
    // width without the lane, so it comes out the column's width.
    lane.setAttribute('data-lane-jump', '')
    lane.removeAttribute('data-lane')
    void getComputedStyle(lane).paddingLeft
    lane.removeAttribute('data-lane-jump')
    settle()
  }, seconds * 1000)
  return () => window.clearTimeout(timer)
}

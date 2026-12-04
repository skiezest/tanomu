/**
 * Puts an element's looping CSS animations on the page's shared clock, so every
 * copy of the same loop is at the same point of its cycle however late it
 * mounted. Use it as a ref: `<span ref={inPhase} />`.
 *
 * An animation normally starts when its element appears, which leaves two
 * working cards orbiting out of step. Starting each one at the timeline's zero
 * makes its progress depend only on the time now.
 */
export function inPhase(element: Element | null) {
  if (!element || typeof element.getAnimations !== 'function') return
  for (const animation of element.getAnimations()) animation.startTime = 0
}

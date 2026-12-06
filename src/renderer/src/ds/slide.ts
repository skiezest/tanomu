import { duration } from './motion'

/**
 * Panels snap to new sizes; while `root` has `data-sliding`, a flex-grow transition makes that a slide. This sets it
 * and calls `settled` once the slide ends, so a column that keeps its width meanwhile lets go only when its panel is
 * still: on the panels' own transitionend, or after twice the slide's duration when none runs (reduced motion,
 * nothing moved, a page in the background). Returns a function that settles it now, for an effect's cleanup.
 */
export function slidePanels(root: HTMLElement | null, settled: () => void): () => void {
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
  timer = window.setTimeout(settle, duration.normal * 1000 * 2)
  return settle
}

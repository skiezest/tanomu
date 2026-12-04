import { useScop } from '@/state/store'

/** The element Settings scrolls to for "Set up a local model…" and the command that opens it. */
export const LOCAL_MODELS_ANCHOR = 'local-models'

/** Go to local models: G then O (for Ollama). */
export const LOCAL_MODELS_BINDING = 'g o'

/**
 * Opens Settings › Agents at Local models (the model menu's set-up row, command `go.localModels`).
 * Kept apart from the Settings components so the command list can import it without a cycle.
 */
export function openLocalModels() {
  useScop.getState().navigate({ kind: 'settings', section: 'agents' })
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  // Settings may still be loading; scroll once the group is there, giving up after about a second.
  let frames = 60
  const scroll = () => {
    const group = document.getElementById(LOCAL_MODELS_ANCHOR)
    if (group) group.scrollIntoView({ block: 'start', behavior: still ? 'auto' : 'smooth' })
    else if (--frames > 0) requestAnimationFrame(scroll)
  }
  requestAnimationFrame(scroll)
}

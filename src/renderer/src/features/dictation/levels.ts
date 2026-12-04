/**
 * The live microphone loudness (0…1) of the dictation session, outside React:
 * it changes a few dozen times a second, so the caret and the wave read it
 * directly instead of re-rendering.
 */
let current = 0
const listeners = new Set<(level: number) => void>()

export function setVoiceLevel(level: number) {
  current = level
  listeners.forEach((listener) => listener(level))
}

/** Calls `listener` with every new level, starting with the current one. */
export function subscribeVoiceLevel(listener: (level: number) => void): () => void {
  listeners.add(listener)
  listener(current)
  return () => void listeners.delete(listener)
}

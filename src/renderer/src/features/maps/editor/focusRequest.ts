/**
 * Lets another pane hand focus to the editor that mounts next, e.g. after naming
 * a new note in the tree. The editor remounts per file, so a direct focus call
 * would land on the outgoing one. Requests expire quickly and reading one is
 * idempotent, so StrictMode's double render can't swallow it.
 */
const WINDOW_MS = 1000
let requestedAt = 0

export function requestEditorFocus() {
  requestedAt = performance.now()
}

export function consumeEditorFocus(): boolean {
  return performance.now() - requestedAt < WINDOW_MS
}

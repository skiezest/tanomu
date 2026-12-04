/**
 * Every video player on screen, so the app's commands (videoCommands.ts) act on
 * the right one: the one in the full-window viewer while it is open, otherwise
 * the one that has the keyboard (clicking a video focuses it).
 */

export interface PlayerHandle {
  /** The player's root: focus inside it makes it the active one. */
  element: () => HTMLElement | null
  /** Shown in the full-window viewer: it takes the keys whatever has focus. */
  modal?: boolean
  togglePlay(): void
  seekBy(seconds: number): void
  toggleMute(): void
  toggleLoop(): void
  toggleFullscreen(): void
}

const players = new Set<PlayerHandle>()

export function registerPlayer(player: PlayerHandle): () => void {
  players.add(player)
  return () => players.delete(player)
}

export function activePlayer(): PlayerHandle | undefined {
  const all = [...players]
  const modal = all.findLast((p) => p.modal)
  if (modal) return modal
  const focused = typeof document === 'undefined' ? null : document.activeElement
  if (!focused) return undefined
  return all.find((p) => p.element()?.contains(focused))
}

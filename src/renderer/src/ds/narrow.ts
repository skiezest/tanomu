/**
 * Narrow windows. A side pane (the maps sidebar, a task's properties or Stage, the review
 * conversation, a map's graph) keeps its place while its view has room for it beside the
 * main content. Below that width it steps aside instead of squeezing the content: hidden,
 * and opened from its button or shortcut as a sheet over the content (a "peek"). Widening
 * the window shows it again the way the user left it; a peek never changes that choice.
 *
 * The pure rules live here so they can be tested; the hook and the store are in useNarrow.ts.
 */

/** How a side pane shows: beside the content, as a sheet over it, or not at all. */
export type PaneMode = 'split' | 'peek' | 'hidden'

export function paneMode({ narrow, open, peeking }: { narrow: boolean; open: boolean; peeking: boolean }): PaneMode {
  if (!narrow) return open ? 'split' : 'hidden'
  return peeking ? 'peek' : 'hidden'
}

/** Whether a view of this width is too narrow for a pane that needs `room`. Unmeasured (0) counts as roomy, so nothing hides before the first layout. */
export function isNarrow(width: number, room: number): boolean {
  return width > 0 && width < room
}

/** The peek after a toggle: a pane opens over the content, or closes if it is the one showing. Only one peeks at a time. */
export function togglePeek(current: string | undefined, id: string): string | undefined {
  return current === id ? undefined : id
}

/** The room each view's side pane needs, measured on the whole view: its content's minimum plus the pane. */
export const PANE_ROOM = {
  /** The maps sidebar (180 at its narrowest) beside 560 for the map, the way a Mac app's sidebar gives way when its window gets narrow. */
  mapsSidebar: 740,
  /** A task's text column (420) beside its 300px properties. */
  taskProperties: 740,
  /** A task's text column (320) beside the Stage (340). */
  stage: 680,
  /** The review's overview or diff (440) beside the conversation (340). */
  reviewChat: 800,
  /** The review's diff (480) beside its file list (284), measured on the review's work area. */
  reviewFiles: 760,
  /** A map's note (320) beside its graph (280), with some give, measured beside the maps sidebar (which holds the notes). */
  mapGraph: 640,
} as const

import { create } from 'zustand'
import { isPaneNarrow, isPeeking, togglePane, usePanes } from '@/ds'

/** The graph's id among the side panes (ds/useNarrow): too narrow for it beside the note, it opens over the note. */
export const GRAPH_PANE = 'maps-graph'
/** The top bar's graph button, the palette, View › Show Graph and ⌘⇧G. */
export const GRAPH_BINDING = 'mod+shift+g'

const KEY = 'scop.maps.graph'

function stored(): boolean {
  try {
    return localStorage.getItem(KEY) !== 'false'
  } catch {
    return true
  }
}

/** Whether the graph is chosen to show beside a roomy map, remembered across sessions. */
export const useGraphChoice = create<{ open: boolean }>(() => ({ open: stored() }))

export function setGraphOpen(open: boolean) {
  useGraphChoice.setState({ open })
  try {
    localStorage.setItem(KEY, JSON.stringify(open))
  } catch {
    // Storage can be unavailable; the choice just won't persist.
  }
}

/** Shows or hides the graph beside the note, or over it while the map is too narrow. */
export function toggleGraph() {
  togglePane(GRAPH_PANE, () => setGraphOpen(!useGraphChoice.getState().open))
}

/** Whether the graph is in view, beside the note or over it. */
export function isGraphShowing(): boolean {
  return isPaneNarrow(GRAPH_PANE) ? isPeeking(GRAPH_PANE) : useGraphChoice.getState().open
}

/** Whether the graph is in view, as the top bar's button shows it. */
export function useGraphShowing(): boolean {
  const open = useGraphChoice((s) => s.open)
  return usePanes((s) => (s.narrow[GRAPH_PANE] ? s.peek === GRAPH_PANE : open))
}

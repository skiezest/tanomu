import { isPaneNarrow, isPeeking, togglePane } from '@/ds'
import { useScop } from '@/state/store'

/** The maps sidebar's id among the side panes (ds/useNarrow). */
export const MAPS_SIDEBAR_PANE = 'maps-sidebar'

/** ⌘\ and the top bar's button: show or hide the maps sidebar, or with the maps too narrow for it, open it over the map. */
export function toggleMapsSidebar() {
  togglePane(MAPS_SIDEBAR_PANE, () => useScop.getState().setUi({ sidebarOpen: !useScop.getState().sidebarOpen }))
}

/** Whether the maps sidebar is in view: beside the map, or over it while the maps are narrow. */
export function isMapsSidebarShowing(): boolean {
  return isPaneNarrow(MAPS_SIDEBAR_PANE) ? isPeeking(MAPS_SIDEBAR_PANE) : useScop.getState().sidebarOpen
}

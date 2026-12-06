import { isPaneNarrow, isPeeking, togglePane } from '@/ds'
import { useScop } from '@/state/store'
import { isParked, slideTo, useStrip } from '@/state/strip'

/** The maps sidebar's id among the side panes (ds/useNarrow). */
export const MAPS_SIDEBAR_PANE = 'maps-sidebar'

/**
 * ⌘\ and the top bar's button: show or hide the maps sidebar, or with the maps too narrow for it, open it over the map.
 * Beside a docked Delegate with no room for both (state/strip.ts), showing it slides the columns over to it, and the
 * Delegate waits at the right edge; hiding it gives the room back.
 */
export function toggleMapsSidebar() {
  if (isParked('sidebar')) return slideTo('sidebar')
  const { sidebarOpen, setUi } = useScop.getState()
  const { columns } = useStrip.getState()
  // Opening it beside the note, the graph and a docked Delegate: the strip makes the room, so it never needs to cover the map.
  if (!sidebarOpen && columns.delegate && columns.graph) {
    slideTo('sidebar')
    return setUi({ sidebarOpen: true })
  }
  togglePane(MAPS_SIDEBAR_PANE, () => setUi({ sidebarOpen: !useScop.getState().sidebarOpen }))
}

/** Whether the maps sidebar is in view: beside the map, or over it while the maps are narrow. */
export function isMapsSidebarShowing(): boolean {
  if (isParked('sidebar')) return false
  return isPaneNarrow(MAPS_SIDEBAR_PANE) ? isPeeking(MAPS_SIDEBAR_PANE) : useScop.getState().sidebarOpen
}

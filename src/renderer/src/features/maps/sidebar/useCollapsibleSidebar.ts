import { useEffect, useLayoutEffect, useRef } from 'react'
import { usePanelRef, type PanelSize } from 'react-resizable-panels'
import { PANE_ROOM, closePeek, laneToPanel, laneToPeek, slidePanels, useNarrowPane } from '@/ds'
import { useScop } from '@/state/store'
import { loadSidebarLayout, saveSidebarLayout } from '@/state/sidebarLayout'
import { parkedEnd, useStrip } from '@/state/strip'
import { MAPS_SIDEBAR_PANE } from './toggleMapsSidebar'

/**
 * The maps sidebar collapses to nothing and comes back at the width you left it, by ⌘\, the
 * top bar's button, or dragging its edge past the minimum. Open/closed and the width survive a restart.
 * `rootRef` is the element whose panels slide (it gets `data-sliding` while they do).
 * Maps too narrow to keep it beside the map (a docked Delegate in a small window) collapse it without
 * changing that choice; there ⌘\ opens it over the map, and widening brings it back.
 * With the note, the graph and a docked Delegate beside it and no room for all four, it takes turns with the
 * Delegate (state/strip.ts): while the Delegate is in view it waits at the left edge, and ⌘\ slides back to it.
 */
export function useCollapsibleSidebar(mapId?: string, path?: string) {
  const chosen = useScop((s) => s.sidebarOpen)
  const rootRef = useRef<HTMLDivElement>(null)
  const { narrow, mode } = useNarrowPane(MAPS_SIDEBAR_PANE, rootRef, PANE_ROOM.mapsSidebar, chosen)
  const parked = useStrip((s) => parkedEnd(s) === 'sidebar')
  const open = mode === 'split' && !parked
  const panelRef = usePanelRef()
  const width = useRef(loadSidebarLayout().width)
  // The size the panel mounts at: the maps area opens with the sidebar as you left it.
  const initialSize = useRef(open ? width.current : 0).current
  const sliding = useRef(false)
  const resting = useRef<number>(undefined)
  const narrowNow = useRef(narrow)
  narrowNow.current = narrow

  useEffect(() => saveSidebarLayout({ open: chosen }), [chosen])
  // Opening a note (or a map, which opens on its entry note) from the sidebar over the content puts it away.
  useEffect(() => closePeek(MAPS_SIDEBAR_PANE), [mapId, path])

  // Its width, for the slide and for its peek while it waits at the edge (MapsView.css): kept as it changes.
  const setSlideWidth = (px: number) => rootRef.current?.style.setProperty('--maps-sidebar-slide-width', `${px}px`)
  useLayoutEffect(() => setSlideWidth(width.current), [])

  // Waiting at the edge or coming back from it (the strip), it slides as one piece with its peek while its panel
  // stays collapsed and the maps' lane holds its room (laneToPeek, laneToPanel, MapsView.css). Before paint, so the
  // lane changes in the same frame as data-parked and the panel do. Declared before the effect below, which leaves
  // the panel alone while a lane is there.
  const mounted = useRef(false)
  const openNow = useRef(open)
  openNow.current = open
  useLayoutEffect(() => {
    const panel = panelRef.current
    const root = rootRef.current
    const first = !mounted.current
    mounted.current = true
    if (!panel || !root) return
    if (parked) {
      if (root.getAttribute('data-lane') === 'peek') return
      setSlideWidth(width.current)
      laneToPeek(root, !panel.isCollapsed(), !first)
      panel.collapse()
      return
    }
    if (!root.hasAttribute('data-lane')) return
    sliding.current = true
    return laneToPanel(root, () => {
      if (openNow.current) panel.resize(width.current)
      sliding.current = false
    })
  }, [parked, panelRef])

  // Opening and closing it otherwise (⌘\, the top bar's button, a narrow window) slides its panel.
  useLayoutEffect(() => {
    const panel = panelRef.current
    const root = rootRef.current
    if (!panel || parked || root?.hasAttribute('data-lane') || panel.isCollapsed() === !open) return
    sliding.current = true
    if (open) setSlideWidth(width.current)
    const settle = slidePanels(root, () => (sliding.current = false))
    if (open) panel.resize(width.current)
    else panel.collapse()
    return settle
  }, [open, panelRef])

  const onResize = (size: PanelSize) => {
    // Mid-slide sizes are the transition, not a drag.
    if (sliding.current) return
    const collapsed = size.inPixels === 0
    // A width counts once the edge rests, so dragging it closed doesn't leave the minimum behind.
    window.clearTimeout(resting.current)
    if (!collapsed) {
      const next = Math.round(size.inPixels)
      setSlideWidth(next)
      resting.current = window.setTimeout(() => {
        width.current = next
        saveSidebarLayout({ width: next })
      }, 300)
    }
    // Dragging the edge past the minimum closes it, and dragging it back opens it. Collapsed for narrow maps, or
    // waiting at the edge while the Delegate has the room, isn't closed.
    if (narrowNow.current || parkedEnd(useStrip.getState()) === 'sidebar') return
    if (collapsed === useScop.getState().sidebarOpen) useScop.getState().setUi({ sidebarOpen: !collapsed })
  }

  return { open, narrow, mode: parked ? ('hidden' as const) : mode, parked, panelRef, rootRef, initialSize, onResize }
}

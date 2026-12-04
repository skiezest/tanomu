import { useEffect, useRef } from 'react'
import { usePanelRef, type PanelSize } from 'react-resizable-panels'
import { PANE_ROOM, closePeek, useNarrowPane } from '@/ds'
import { useScop } from '@/state/store'
import { loadSidebarLayout, saveSidebarLayout } from '@/state/sidebarLayout'
import { MAPS_SIDEBAR_PANE } from './toggleMapsSidebar'

/**
 * The maps sidebar collapses to nothing and comes back at the width you left it, by ⌘\, the
 * top bar's button, or dragging its edge past the minimum. Open/closed and the width survive a restart.
 * `rootRef` is the element whose panels slide (it gets `data-sliding` while they do).
 * Maps too narrow to keep it beside the map (a docked Delegate in a small window) collapse it without
 * changing that choice; there ⌘\ opens it over the map, and widening brings it back.
 */
export function useCollapsibleSidebar(mapId?: string, path?: string) {
  const chosen = useScop((s) => s.sidebarOpen)
  const rootRef = useRef<HTMLDivElement>(null)
  const { narrow, mode } = useNarrowPane(MAPS_SIDEBAR_PANE, rootRef, PANE_ROOM.mapsSidebar, chosen)
  const open = mode === 'split'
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

  useEffect(() => {
    const panel = panelRef.current
    if (!panel || panel.isCollapsed() === !open) return
    // The panels snap to their new sizes; a transition on flex-grow makes that a slide.
    const root = rootRef.current
    const settle = () => {
      sliding.current = false
      root?.removeAttribute('data-sliding')
    }
    sliding.current = true
    root?.setAttribute('data-sliding', '')
    if (open) panel.resize(width.current)
    else panel.collapse()
    const done = window.setTimeout(settle, 260)
    return () => {
      window.clearTimeout(done)
      settle()
    }
  }, [open, panelRef])

  const onResize = (size: PanelSize) => {
    // Mid-slide sizes are the transition, not a drag.
    if (sliding.current) return
    const collapsed = size.inPixels === 0
    // A width counts once the edge rests, so dragging it closed doesn't leave the minimum behind.
    window.clearTimeout(resting.current)
    if (!collapsed) {
      const next = Math.round(size.inPixels)
      resting.current = window.setTimeout(() => {
        width.current = next
        saveSidebarLayout({ width: next })
      }, 300)
    }
    // Dragging the edge past the minimum closes it, and dragging it back opens it. Collapsed for narrow maps isn't closed.
    if (narrowNow.current) return
    if (collapsed === useScop.getState().sidebarOpen) useScop.getState().setUi({ sidebarOpen: !collapsed })
  }

  return { open, narrow, mode, panelRef, rootRef, initialSize, onResize }
}

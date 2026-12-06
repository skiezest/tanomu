import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import { usePanelRef, type PanelSize } from 'react-resizable-panels'
import { slidePanels, useWidth } from '@/ds'
import { useGraphChoice } from '@/features/maps'
import { shownView } from '@/state/home'
import { loadSidebarLayout } from '@/state/sidebarLayout'
import { useActiveProject, useScop } from '@/state/store'
import { STRIP, needsStrip, parkedEnd, slideTo, useStrip } from '@/state/strip'

/**
 * Works out whether the maps' two ends take turns (state/strip.ts) from the window's width and what's open, and
 * slides the docked Delegate out to the right edge and back. `body` is the element the columns fill.
 */
export function useStripLayout(body: RefObject<HTMLElement | null>, docked: boolean) {
  const width = useWidth(body)
  const project = useActiveProject()
  const onMaps = useScop((s) => shownView(s.view).kind === 'maps') && project.maps.length > 0
  const sidebarOpen = useScop((s) => s.sidebarOpen)
  const graphOpen = useGraphChoice((s) => s.open)
  const dockWidth = useRef<number>(STRIP.dock)

  const columns = { sidebar: onMaps && sidebarOpen, graph: onMaps && graphOpen, delegate: docked }
  const active = needsStrip(columns, { body: width, sidebar: loadSidebarLayout().width, dock: dockWidth.current })
  useLayoutEffect(() => {
    useStrip.setState({ active, columns: { sidebar: columns.sidebar, graph: columns.graph, delegate: columns.delegate } })
  }, [active, columns.sidebar, columns.graph, columns.delegate])

  // Whatever opens the Delegate or the sidebar (a shortcut, the menu, the launcher, a notification) brings it into view.
  useEffect(
    () =>
      useScop.subscribe((s, prev) => {
        if (s.delegateOpen && !prev.delegateOpen) slideTo('delegate')
        if (s.sidebarOpen && !prev.sidebarOpen) slideTo('sidebar')
      }),
    [],
  )

  return { dock: useDockSlide(body, dockWidth) }
}

/** The docked Delegate's panel: it collapses to the right edge while it waits there, keeping its width so it slides rather than squeezes. */
function useDockSlide(body: RefObject<HTMLElement | null>, width: { current: number }) {
  const panelRef = usePanelRef()
  const parked = useStrip((s) => parkedEnd(s) === 'delegate')
  const sliding = useRef(false)

  useEffect(() => {
    const panel = panelRef.current
    const root = body.current
    if (!panel || panel.isCollapsed() === parked) return
    sliding.current = true
    root?.style.setProperty('--dock-slide-width', `${width.current}px`)
    const settle = slidePanels(root, () => (sliding.current = false))
    if (parked) panel.collapse()
    else panel.resize(width.current)
    return settle
  }, [parked, panelRef, body, width])

  const onResize = (size: PanelSize) => {
    if (sliding.current || parkedEnd(useStrip.getState()) === 'delegate') return
    // Dragging its edge past the minimum closes it, as the sidebar's and the graph's do.
    if (size.inPixels === 0) return useScop.getState().setUi({ delegateOpen: false })
    width.current = Math.round(size.inPixels)
  }

  return { panelRef, parked, onResize }
}

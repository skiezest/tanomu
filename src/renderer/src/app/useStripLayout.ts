import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import { usePanelRef, type PanelSize } from 'react-resizable-panels'
import { duration, laneToPanel, laneToPeek, useWidth } from '@/ds'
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

  // A slide begins the moment it's asked for (a click, ⌘\, the window narrowing), before React redraws the columns:
  // the frame says so at once, so each transition in it takes the slide's spring (App.css), and the row stops leaning.
  useLayoutEffect(() => {
    let timer = 0
    const unsubscribe = useStrip.subscribe((s, prev) => {
      if (parkedEnd(s) === parkedEnd(prev)) return
      const frame = body.current?.closest<HTMLElement>('.app__frame')
      if (!frame) return
      frame.setAttribute('data-strip-sliding', '')
      frame.removeAttribute('data-peeking')
      frame.removeAttribute('data-pulling')
      frame.style.removeProperty('--strip-pull')
      window.clearTimeout(timer)
      timer = window.setTimeout(() => frame.removeAttribute('data-strip-sliding'), duration.slide * 1000)
    })
    return () => {
      unsubscribe()
      window.clearTimeout(timer)
    }
  }, [body])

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

/**
 * The docked Delegate's panel: it collapses to the right edge while the Delegate waits there, keeping its width so
 * it slides rather than squeezes. While it waits or slides, the body's lane holds its room (laneToPeek, laneToPanel).
 */
function useDockSlide(body: RefObject<HTMLElement | null>, width: { current: number }) {
  const panelRef = usePanelRef()
  const parked = useStrip((s) => parkedEnd(s) === 'delegate')
  const sliding = useRef(false)
  const mounted = useRef(false)
  // Its width, for the slide and for its peek while it waits at the edge (App.css): kept as it changes.
  const setSlideWidth = (px: number) => body.current?.style.setProperty('--dock-slide-width', `${px}px`)
  useLayoutEffect(() => setSlideWidth(width.current), [])

  // Before paint, so the lane changes in the same frame as data-parked and the panel do.
  useLayoutEffect(() => {
    const panel = panelRef.current
    const root = body.current
    const first = !mounted.current
    mounted.current = true
    if (!root) return
    // Undocked or closed: no column, so no lane.
    if (!panel) return void root.removeAttribute('data-lane')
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
      panel.resize(width.current)
      sliding.current = false
    })
  }, [parked, panelRef, body, width])

  const onResize = (size: PanelSize) => {
    if (sliding.current || parkedEnd(useStrip.getState()) === 'delegate') return
    // Dragging its edge past the minimum closes it, as the sidebar's and the graph's do.
    if (size.inPixels === 0) return useScop.getState().setUi({ delegateOpen: false })
    width.current = Math.round(size.inPixels)
    setSlideWidth(width.current)
  }

  return { panelRef, parked, onResize }
}

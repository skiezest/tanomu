import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'
import { GraphEngine, type GraphDisplay, type GraphForces, type GraphInput, type GraphLayout } from './engine'
import './GraphCanvas.css'

export interface GraphCanvasHandle {
  fit(): void
  zoomBy(factor: number): void
}

interface GraphCanvasProps {
  data: GraphInput
  layout: GraphLayout
  /** Where the tree starts: the map's entry note, or the current note in a local graph. */
  roots: string[]
  activeId?: string
  forces: GraphForces
  display: GraphDisplay
  onOpen: (id: string) => void
}

/** Mounts the canvas graph engine and keeps it in sync with props, size and theme. */
export const GraphCanvas = forwardRef<GraphCanvasHandle, GraphCanvasProps>(function GraphCanvas(
  { data, layout, roots, activeId, forces, display, onOpen },
  handle,
) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const engineRef = useRef<GraphEngine>(null)
  const onOpenRef = useRef(onOpen)
  onOpenRef.current = onOpen
  const initialLayout = useRef(layout).current

  useImperativeHandle(handle, () => ({
    fit: () => engineRef.current?.fit(),
    zoomBy: (factor) => engineRef.current?.zoomBy(factor),
  }))

  useEffect(() => {
    const canvas = canvasRef.current!
    const engine = new GraphEngine(canvas, { onOpen: (id) => onOpenRef.current(id) }, initialLayout)
    engineRef.current = engine

    const resize = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      if (width > 0 && height > 0) engine.resize(width, height)
    })
    resize.observe(canvas.parentElement!)

    // Re-read colors when the theme flips, by attribute or by the system setting.
    const theme = new MutationObserver(() => engine.readPalette())
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class', 'style'] })
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const onMedia = () => engine.readPalette()
    media.addEventListener('change', onMedia)

    return () => {
      resize.disconnect()
      theme.disconnect()
      media.removeEventListener('change', onMedia)
      engine.destroy()
      engineRef.current = null
    }
  }, [initialLayout])

  // Layout first, so the first data already knows where the tree starts.
  useEffect(() => engineRef.current?.setLayout(layout, roots), [layout, roots])
  useEffect(() => engineRef.current?.setData(data.nodes, data.links), [data])
  useEffect(() => engineRef.current?.setActive(activeId), [activeId])
  useEffect(() => engineRef.current?.setForces(forces), [forces])
  useEffect(() => engineRef.current?.setDisplay(display), [display])

  return (
    <div className="maps-graph-canvas">
      <canvas ref={canvasRef} aria-label="Graph of notes and links" role="img" />
    </div>
  )
})

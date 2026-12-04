import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode, type WheelEvent } from 'react'
import type { StageAction, StageInput, StageSize, StageSurface } from '@shared/bridge'
import type { ID } from '@shared/types'
import { MODIFIER_BITS } from './input'
import { DeviceFrame, matchDevice, type DeviceMatch } from '@/ds'
import { CAPTION_SPACE, DEVICE_MARGIN, WINDOW_BAR, fitDevice, fitInside, fitMacWindow, fitWindow, toSurface, type DevicePlacement, type Fit } from './fit'
import { endOf } from './pointer'
import { StageMarkers } from './StageMarkers'
import { StagePointer, type PointerMode } from './StagePointer'
import { latestFrame, onFrame, type StageFrame } from './stageStore'

interface StageScreenProps {
  taskId: ID
  surface: StageSurface
  trail: StageAction[]
  /** The last few actions on this surface, pointed or not, oldest first: they drive the agent's pointer. */
  recent: readonly StageAction[]
  /** Where the agent last acted on this surface, so its pointer stands there when the Stage opens mid-run. */
  rest?: StageAction
  /** The user has control: every input goes to the surface. */
  driving: boolean
  pointer: PointerMode
  /** The browser window's bar (the address field), drawn above the page. */
  bar?: ReactNode
  /** Under the device or window: what it is, and its size. */
  caption?: { name: string; detail?: string }
  /** The user's input, in surface coordinates. Sending it is what takes control, so it comes whether or not they're driving. */
  onInput: (input: StageInput) => void
  /** Called once the first frame of this surface has been drawn (and when frames stop matching the surface). */
  onHasFrame: (has: boolean) => void
}

type Placed = { screen: Fit; frame?: { kind: 'device'; match: DeviceMatch; at: DevicePlacement } | { kind: 'window' | 'mac' | 'plain'; at: DevicePlacement } }

/**
 * The live surface, standing on the Stage like an object: a phone in its frame,
 * a page in a browser window or a Mac app's own window, a soft shadow under it
 * and its name below.
 * Frames are drawn onto a canvas, the agent's marks and pointer on top, and the
 * user's input is mapped back to surface coordinates.
 */
export function StageScreen({ taskId, surface, trail, recent, rest, driving, pointer, bar, caption, onInput, onHasFrame }: StageScreenProps) {
  const box = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [boxSize, setBoxSize] = useState<StageSize>({ width: 0, height: 0 })
  const [surfaceSize, setSurfaceSize] = useState<StageSize>()
  const [flying, setFlying] = useState<string[]>([])
  const windowRadius = useRef(0)
  // Always framed (SCP-21 removed the setting): a simulator's screen sits in its device.
  const framed = surface === 'simulator'

  /** Where the surface goes in a box: in a browser window, as the Mac window it is, inside its device, or plainly fitted. */
  const place = (area: StageSize, size: StageSize): Placed => {
    if (surface === 'browser') {
      const at = fitWindow(area, size, windowRadius.current, CAPTION_SPACE)
      return { screen: at.screen, frame: { kind: 'window', at } }
    }
    if (surface === 'mac') {
      // A captured Mac window already has its own title bar, so it only needs its corners and shadow.
      const at = fitMacWindow(area, size, windowRadius.current, CAPTION_SPACE)
      return { screen: at.screen, frame: { kind: 'mac', at } }
    }
    const match = framed ? matchDevice(size.width, size.height, { points: true, loose: true }) : undefined
    if (match) {
      const at = fitDevice(area, size, match, CAPTION_SPACE)
      return { screen: at.screen, frame: { kind: 'device', match, at } }
    }
    const inner = fitInside({ width: area.width - DEVICE_MARGIN * 2, height: area.height - DEVICE_MARGIN * 2 - CAPTION_SPACE }, size)
    const screen = { ...inner, left: inner.left + DEVICE_MARGIN, top: inner.top + DEVICE_MARGIN }
    return { screen, frame: { kind: 'plain', at: { screen, outer: screen, radius: 0 } } }
  }
  const placed = surfaceSize ? place(boxSize, surfaceSize) : undefined
  const fit: Fit | undefined = placed?.screen
  const latestProps = useRef({ fit, onInput, onHasFrame, place })
  latestProps.current = { fit, onInput, onHasFrame, place }

  useLayoutEffect(() => {
    const element = box.current
    if (!element) return
    windowRadius.current = parseFloat(getComputedStyle(element).getPropertyValue('--stage-window-radius')) || 0
    const observer = new ResizeObserver(([entry]) => setBoxSize({ width: entry.contentRect.width, height: entry.contentRect.height }))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  // Frames bypass React: decode the newest, draw it, skip any that arrived while decoding.
  useEffect(() => {
    let pending: StageFrame | undefined
    let busy = false
    let drawn = false
    let alive = true
    const image = new Image()

    const draw = async (frame: StageFrame) => {
      busy = true
      image.src = `data:image/jpeg;base64,${frame.data}`
      try {
        await image.decode()
        const target = canvas.current
        if (!alive || !target) return
        const { width, height } = target.getBoundingClientRect()
        const dpr = window.devicePixelRatio || 1
        if (target.width !== Math.round(width * dpr) || target.height !== Math.round(height * dpr)) {
          target.width = Math.round(width * dpr)
          target.height = Math.round(height * dpr)
        }
        const context = target.getContext('2d')
        if (!context) return
        context.imageSmoothingQuality = 'high'
        context.clearRect(0, 0, target.width, target.height)
        drawScreen(context, image, latestProps.current.place({ width, height }, frame.size), dpr)
        setSurfaceSize((size) => (size?.width === frame.size.width && size.height === frame.size.height ? size : frame.size))
        if (!drawn) latestProps.current.onHasFrame((drawn = true))
      } catch {
        // A frame that fails to decode is skipped; the next one replaces it.
      } finally {
        busy = false
        const next = pending
        pending = undefined
        if (next && alive) void draw(next)
      }
    }
    const push = (frame: StageFrame) => {
      if (frame.surface !== surface) return
      if (busy) pending = frame
      else void draw(frame)
    }

    latestProps.current.onHasFrame(false)
    setSurfaceSize(undefined)
    const first = latestFrame(taskId)
    if (first) push(first)
    const off = onFrame(taskId, push)
    return () => {
      alive = false
      off()
    }
  }, [taskId, surface])

  // Redraw the last frame when the pane resizes, so it never looks stretched.
  useEffect(() => {
    const frame = latestFrame(taskId)
    const target = canvas.current
    if (!frame || frame.surface !== surface || !target || boxSize.width === 0) return
    const image = new Image()
    image.src = `data:image/jpeg;base64,${frame.data}`
    void image.decode().then(() => {
      const dpr = window.devicePixelRatio || 1
      target.width = Math.round(boxSize.width * dpr)
      target.height = Math.round(boxSize.height * dpr)
      const context = target.getContext('2d')
      if (context) drawScreen(context, image, latestProps.current.place(boxSize, frame.size), dpr)
    }, () => undefined)
  }, [boxSize, taskId, surface, framed])

  const point = (event: MouseEvent | WheelEvent) => {
    const rect = box.current?.getBoundingClientRect()
    const { fit } = latestProps.current
    return rect && fit ? toSurface({ x: event.clientX - rect.left, y: event.clientY - rect.top }, fit) : null
  }

  const onClick = (event: MouseEvent) => {
    const at = point(event)
    if (!at) return
    box.current?.focus({ preventScroll: true })
    latestProps.current.onInput({ type: 'click', ...at })
  }
  const onWheel = (event: WheelEvent) => {
    // Pages and windows scroll; a wheel over the phone would take control for nothing.
    if (surface === 'simulator') return
    const at = point(event)
    const scale = latestProps.current.fit?.scale || 1
    if (at) latestProps.current.onInput({ type: 'scroll', ...at, dx: event.deltaX / scale, dy: event.deltaY / scale })
  }
  const onKeyDown = (event: KeyboardEvent) => {
    // Keys typed into the window's address field are its own; Escape hands control back (see StagePane).
    if (event.target !== event.currentTarget || event.key === 'Escape' || event.nativeEvent.isComposing) return
    // While the agent drives, only typing takes over (not on the phone, which has its own keyboard); shortcuts still reach the app.
    if (!driving && (surface === 'simulator' || !takesOver(event))) return
    event.preventDefault()
    event.stopPropagation()
    const modifiers =
      (event.altKey ? MODIFIER_BITS.alt : 0) | (event.ctrlKey ? MODIFIER_BITS.ctrl : 0) | (event.metaKey ? MODIFIER_BITS.meta : 0) | (event.shiftKey ? MODIFIER_BITS.shift : 0)
    latestProps.current.onInput({ type: 'key', key: event.key, code: event.code, modifiers, ...(event.key.length === 1 ? { text: event.key } : {}) })
  }

  const frame = placed?.frame
  const outer = frame?.at.outer
  const restAt = rest ?? [...trail].reverse().find((action) => action.by === 'agent' && action.x !== undefined)
  return (
    <div
      ref={box}
      className={driving ? 'stage-screen stage-screen--driving' : 'stage-screen'}
      tabIndex={fit ? 0 : -1}
      onClick={onClick}
      onWheel={onWheel}
      onKeyDown={onKeyDown}
      aria-label={driving ? 'Stage: you have control' : 'Stage: click or type to take control'}
      role="application"
    >
      {outer && <span className="stage-screen__floor" style={{ left: outer.left + outer.width * 0.1, top: outer.top + outer.height - 10, width: outer.width * 0.8 }} />}
      {frame?.kind === 'device' && <DeviceFrame {...deviceProps(frame.match, frame.at)} layer="body" />}
      {(frame?.kind === 'window' || frame?.kind === 'mac') && outer && <span className="stage-window" style={rect(outer)} />}
      {frame?.kind === 'plain' && outer && <span className="stage-screen__plain" style={rect(outer)} />}
      <canvas ref={canvas} className="stage-screen__canvas" />
      {frame?.kind === 'device' && <DeviceFrame {...deviceProps(frame.match, frame.at)} layer="overlay" />}
      {frame?.kind === 'mac' && outer && <span className="stage-window__chrome" style={rect(outer)} />}
      {frame?.kind === 'window' && outer && (
        // Over the page: the window's edge, and its bar with the address field.
        <div className="stage-window__chrome" style={rect(outer)}>
          <div className="stage-window__bar" style={{ height: WINDOW_BAR }} onClick={(event) => event.stopPropagation()}>
            {bar}
          </div>
        </div>
      )}
      {fit && <StageMarkers trail={trail} fit={fit} hidden={flying} />}
      {fit && (
        <StagePointer key={surface} surface={surface} fit={fit} radius={frame?.kind === 'device' ? frame.at.radius : 0} recent={recent} rest={restAt && endOf(restAt)} mode={pointer} onFlight={setFlying} />
      )}
      {outer && caption && (
        <div className="stage-screen__caption" style={{ top: outer.top + outer.height + 10, left: outer.left, width: outer.width }}>
          <span className="stage-screen__caption-name">{frame?.kind === 'device' ? caption.name || frame.match.device.name : caption.name}</span>
          {caption.detail && <span className="stage-screen__caption-detail">{caption.detail}</span>}
        </div>
      )}
    </div>
  )
}

const rect = ({ left, top, width, height }: { left: number; top: number; width: number; height: number }) => ({ left, top, width, height })

/** Keys that mean "I'm typing here": they take control. Shortcuts (⌘, ⌃), Tab and bare modifiers don't. */
function takesOver(event: KeyboardEvent): boolean {
  if (event.metaKey || event.ctrlKey) return false
  return !['Tab', 'Shift', 'Alt', 'Meta', 'Control', 'CapsLock', 'Fn'].includes(event.key)
}

/** Draws the frame image into the screen's area, clipped to the device's screen corners or the window's lower ones. */
function drawScreen(context: CanvasRenderingContext2D, image: HTMLImageElement, placed: Placed, dpr: number) {
  const area = placed.screen
  const radius = placed.frame?.at.radius ?? 0
  context.save()
  if (radius > 0) {
    // A page's top edge meets the window bar square; its lower corners follow the window's, just inside its border.
    const corners = placed.frame?.kind === 'window' ? [0, 0, (radius - 1) * dpr, (radius - 1) * dpr] : radius * dpr
    context.beginPath()
    context.roundRect(area.left * dpr, area.top * dpr, area.width * dpr, area.height * dpr, corners)
    context.clip()
  }
  context.drawImage(image, area.left * dpr, area.top * dpr, area.width * dpr, area.height * dpr)
  context.restore()
}

function deviceProps(match: DeviceMatch, device: DevicePlacement) {
  const { left, top, width, height } = device.outer
  return {
    match,
    screen: { width: device.screen.width, height: device.screen.height },
    className: 'stage-screen__device',
    style: { left, top, width, height },
    'aria-hidden': true,
  }
}

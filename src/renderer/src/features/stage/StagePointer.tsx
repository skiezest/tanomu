import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { useReducedMotion } from 'motion/react'
import type { StageAction, StageSurface } from '@shared/bridge'
import { motionPresets } from '@/ds'
import { Copy, Keyboard } from '@/ds/icons'
import { toBox, type Fit } from './fit'
import { anchorFor, arcControl, arcPoint, easeInOut, easeOut, endOf, heading, hurriedTravel, isFresh, isStroke, keyLabel, nextStep, scrollDirection, tilt, travelDuration, unseenActions, windUp, type Point } from './pointer'
import { Typed } from './Typed'

const timing = motionPresets.pointer

/** `active`: the agent has the Stage. `parked`: you do, so it waits where it stopped. `hidden`: it isn't working. */
export type PointerMode = 'active' | 'parked' | 'hidden'

/** Passing effects for actions without a point of their own. */
type Effect =
  | { id: string; type: 'keycap'; at?: Point; label: string }
  | { id: string; type: 'bubble'; at?: Point; text: string; pasted?: boolean }
  | { id: string; type: 'sweep' }
  | { id: string; type: 'shutter' }

/** How long an effect stays mounted: its entrance, the linger and its fade, with room to spare. */
const EFFECT_LIFE_MS = 2200

interface StagePointerProps {
  surface: StageSurface
  /** Where the surface is drawn in the box. */
  fit: Fit
  /** The screen's corner radius in box pixels, so a screenshot's flash follows a phone's corners. */
  radius: number
  /** The last few actions on this surface, of any kind, oldest first. */
  recent: readonly StageAction[]
  /** Where the agent last acted, in surface coordinates, so the pointer stands there when the Stage opens mid-run. */
  rest?: Point
  mode: PointerMode
  /** The actions whose markers wait for the pointer to land: the one it's on its way to, then those queued behind it. */
  onFlight: (ids: string[]) => void
}

/**
 * The agent's pointer: an arrow on a page or a Mac window, a fingertip on a phone. Each step
 * winds up, travels an arc, presses and springs back, so you can follow where
 * the agent went and what it did. Keys, typing into the simulator, page loads
 * and screenshots get their own passing effects. Positions are set on the
 * element directly, frame by frame, so nothing re-renders while it moves.
 * Steps that come quicker than it can play them (a batch from scop_browser_act)
 * queue up and play in order, quicker while others wait: the agent never waits
 * for the pointer, and the pointer never skips to the end.
 */
export function StagePointer({ surface, fit, radius, recent, rest, mode, onFlight }: StagePointerProps) {
  const reduced = useReducedMotion() ?? false
  const element = useRef<HTMLDivElement>(null)
  /** Where it stands, in surface coordinates. */
  const home = useRef<Point | undefined>(rest)
  /** Where it's drawn right now, in box pixels. */
  const shown = useRef<Point | undefined>(undefined)
  const moving = useRef(false)
  const run = useRef({ cancelled: false })
  const latest = recent[recent.length - 1]
  const handled = useRef<string | undefined>(latest?.id)
  /** Steps waiting their turn, oldest first, and whether one is playing. */
  const queue = useRef<StageAction[]>([])
  const playing = useRef(false)
  /** The step it's travelling to, whose marker waits for it. */
  const flying = useRef<string | undefined>(undefined)
  const fitRef = useRef(fit)
  fitRef.current = fit
  const [visible, setVisible] = useState(!!rest)
  const visibleRef = useRef(visible)
  visibleRef.current = visible
  const [shape, setShape] = useState<'arrow' | 'ibeam'>(latest?.kind === 'type' ? 'ibeam' : 'arrow')
  const [entrance, setEntrance] = useState<{ key: number; kind: 'land' | 'wake' } | undefined>()
  const [effects, setEffects] = useState<Effect[]>([])
  const timers = useRef(new Set<number>())

  const place = (point: Point) => {
    shown.current = point
    element.current?.style.setProperty('transform', `translate3d(${point.x}px, ${point.y}px, 0)`)
  }
  const set = (name: string, value: string) => element.current?.style.setProperty(name, value)
  const phase = (value: 'rest' | 'wind' | 'travel' | 'press') => {
    if (element.current) element.current.dataset.phase = value
  }

  const addEffect = (effect: Effect) => {
    setEffects((list) => [...list.slice(-3), effect])
    const timer = window.setTimeout(() => {
      timers.current.delete(timer)
      setEffects((list) => list.filter((item) => item.id !== effect.id))
    }, EFFECT_LIFE_MS)
    timers.current.add(timer)
  }

  useEffect(() => {
    const pending = timers.current
    return () => {
      run.current.cancelled = true
      pending.forEach((timer) => window.clearTimeout(timer))
    }
  }, [])

  // Keep standing on the same spot of the surface when the pane resizes.
  useLayoutEffect(() => {
    if (!moving.current && home.current) place(toBox(home.current, fit))
  }, [fit.left, fit.top, fit.scale])

  // Parked while you drive, gone when the agent stops; waking up gets a small hop.
  const previousMode = useRef(mode)
  useEffect(() => {
    if (mode !== 'active') {
      run.current.cancelled = true
      queue.current = []
      moving.current = false
      phase('rest')
      set('--tilt', '0deg')
      if (home.current) place(toBox(home.current, fitRef.current))
      onFlight([])
    }
    if (previousMode.current === 'parked' && mode === 'active' && !reduced) setEntrance((e) => ({ key: (e?.key ?? 0) + 1, kind: 'wake' }))
    previousMode.current = mode
  }, [mode])

  useEffect(() => {
    const unseen = unseenActions(recent, handled.current)
    if (!unseen.length) return
    handled.current = unseen[unseen.length - 1].id
    if (mode === 'parked') return
    for (const action of unseen) {
      if (action.by === 'user') continue
      if (isFresh(action, Date.now())) {
        queue.current.push(action)
        continue
      }
      // Happened a while ago (another tab, a reopened Stage): stand where it left off.
      if (action.x !== undefined && action.y !== undefined) {
        home.current = endOf(action)
        place(toBox(home.current, fitRef.current))
        setVisible(true)
      }
    }
    // Hide the marks of steps that just queued behind the one playing.
    if (playing.current) flight(flying.current)
    void play()
  }, [latest?.id])

  /** Plays queued steps one after another until the queue is empty or a newer run took over. */
  async function play() {
    if (playing.current) return
    playing.current = true
    for (let next = nextStep(queue.current, Date.now()); next; next = nextStep(queue.current, Date.now())) {
      const token = { cancelled: false }
      run.current = token
      await perform(next.step, token, next.hurry)
      if (token.cancelled) break
    }
    playing.current = false
  }

  /** Markers wait for the pointer: the one it's travelling to and the ones queued behind it. */
  const flight = (id?: string) => {
    flying.current = id
    onFlight([...(id ? [id] : []), ...queue.current.filter((action) => action.x !== undefined).map((action) => action.id)])
  }

  /** Waits `ms`, or less when cancelled; resolves whether it's still this step's turn. */
  const wait = (ms: number, token: { cancelled: boolean }) =>
    new Promise<boolean>((resolve) => {
      const timer = window.setTimeout(() => {
        timers.current.delete(timer)
        resolve(!token.cancelled)
      }, ms)
      timers.current.add(timer)
    })

  /** Runs `update(t)` once a frame for `ms`; resolves false if a newer step took over. */
  const tween = (ms: number, update: (t: number) => void, token: { cancelled: boolean }) =>
    new Promise<boolean>((resolve) => {
      const start = performance.now()
      const step = (now: number) => {
        if (token.cancelled) return resolve(false)
        const t = Math.min(1, (now - start) / ms)
        update(t)
        if (t < 1) requestAnimationFrame(step)
        else resolve(true)
      }
      requestAnimationFrame(step)
    })

  async function perform(action: StageAction, token: { cancelled: boolean }, hurry = false) {
    const box = (point: Point) => toBox(point, fitRef.current)
    const id = `${action.id}-fx`

    if (action.x === undefined || action.y === undefined) {
      const at = visibleRef.current ? home.current : undefined
      if (action.kind === 'key') addEffect({ id, type: 'keycap', at, label: keyLabel(action.label ?? '') })
      else if (action.kind === 'type' || action.kind === 'paste') addEffect({ id, type: 'bubble', at, text: clip(action.label ?? ''), pasted: action.kind === 'paste' })
      else if (action.kind === 'navigate') {
        setShape('arrow')
        addEffect({ id, type: 'sweep' })
      } else if (action.kind === 'screenshot') addEffect({ id, type: 'shutter' })
      return
    }

    const target = { x: action.x, y: action.y }
    const to = box(target)
    flight(action.id)

    if (reduced || !visibleRef.current || !shown.current) {
      // First appearance (or reduced motion): set down on the spot instead of travelling there.
      place(to)
      home.current = target
      setVisible(true)
      if (!reduced) {
        setEntrance((e) => ({ key: (e?.key ?? 0) + 1, kind: 'land' }))
        if (!(await wait(timing.travelMin, token))) return
      }
    } else {
      moving.current = true
      const from = shown.current
      // In a hurry it sets off without winding up.
      const back = hurry ? { x: 0, y: 0 } : windUp(from, to)
      phase('wind')
      if (!hurry && !(await tween(timing.anticipate, (t) => place({ x: from.x + back.x * easeOut(t), y: from.y + back.y * easeOut(t) }), token))) return
      const start = shown.current
      const control = arcControl(start, to)
      set('--tilt', `${tilt(start, to)}deg`)
      set('--heading', `${heading(start, to)}deg`)
      phase('travel')
      const hop = distance(start, to)
      const travelled = await tween(hurry ? hurriedTravel(hop) : travelDuration(hop), (t) => place(arcPoint(start, control, to, easeInOut(t))), token)
      set('--tilt', '0deg')
      moving.current = false
      if (!travelled) return
      home.current = target
    }

    setShape(action.kind === 'type' ? 'ibeam' : 'arrow')

    if (isStroke(action)) {
      phase('press')
      if (!(await wait(timing.press, token))) return
      const end = { x: action.toX!, y: action.toY! }
      const from = box(target)
      const until = box(end)
      set('--heading', `${heading(from, until)}deg`)
      // The stroke's mark draws itself along with the drag.
      flight()
      moving.current = true
      const dragged = await tween(travelDuration(distance(from, until)), (t) => place(lerp(from, until, easeInOut(t))), token)
      moving.current = false
      if (!dragged) return
      home.current = end
      phase('rest')
      return
    }

    flight()

    if (action.kind === 'scroll') {
      // A nudge the way the page went, and back (follow-through).
      const direction = scrollDirection(action.label)
      phase('rest')
      await tween(timing.release, (t) => place({ x: to.x + direction.x * 5 * Math.sin(Math.PI * t), y: to.y + direction.y * 5 * Math.sin(Math.PI * t) }), token)
      return
    }

    phase('press')
    if (!(await wait(action.kind === 'press' ? timing.press + timing.hold : timing.press, token))) return
    phase('rest')
  }

  const touchSize = Math.max(20, Math.min(40, 38 * fit.scale))
  const anchor = (at?: Point) => anchorFor(at ? toBox(at, fit) : undefined, fit)

  return (
    <div className="stage-pointer-layer" aria-hidden>
      {effects.map((effect) => {
        switch (effect.type) {
          case 'keycap': {
            const at = anchor(effect.at)
            return (
              <span key={effect.id} className="stage-fx stage-fx--keycap" data-anchored={effect.at ? '' : undefined} style={{ left: at.x, top: at.y }}>
                <kbd className="stage-fx__key">{effect.label}</kbd>
              </span>
            )
          }
          case 'bubble': {
            const at = anchor(effect.at)
            return (
              <span key={effect.id} className="stage-fx stage-fx--bubble" data-anchored={effect.at ? '' : undefined} style={{ left: at.x, top: at.y }}>
                <span className="stage-fx__bubble">
                  {effect.pasted ? <Copy size={12} /> : <Keyboard size={12} />}
                  {/* Pasted text lands all at once; typed text appears letter by letter. */}
                  <Typed text={effect.text} play={!reduced && !effect.pasted} />
                </span>
              </span>
            )
          }
          case 'sweep':
            return <span key={effect.id} className="stage-fx stage-fx--sweep" style={{ left: fit.left, top: fit.top, width: fit.width }} />
          case 'shutter':
            return (
              <span
                key={effect.id}
                className="stage-fx stage-fx--shutter"
                style={{ left: fit.left, top: fit.top, width: fit.width, height: fit.height, ['--fx-radius' as string]: `${radius}px`, ['--fx-inset' as string]: `${Math.max(10, radius * 0.3)}px` }}
              >
                <span className="stage-fx__flash" />
                <span className="stage-fx__corner" data-corner="tl" />
                <span className="stage-fx__corner" data-corner="tr" />
                <span className="stage-fx__corner" data-corner="bl" />
                <span className="stage-fx__corner" data-corner="br" />
              </span>
            )
        }
      })}
      <div
        ref={element}
        className="stage-pointer"
        data-surface={surface}
        data-mode={visible ? mode : 'hidden'}
        data-phase="rest"
        data-shape={shape}
        style={{ ['--touch-size' as string]: `${touchSize}px` } as CSSProperties}
      >
        <div key={entrance?.key ?? 0} className="stage-pointer__body" data-entrance={entrance?.kind}>
          {surface !== 'simulator' ? (
            shape === 'ibeam' ? (
              <svg className="stage-pointer__ibeam" viewBox="0 0 24 24" width="24" height="24">
                <path d="M8.5 4.5h7M12 4.5v15M8.5 19.5h7" />
              </svg>
            ) : (
              <svg className="stage-pointer__arrow" viewBox="0 0 24 24" width="24" height="24">
                <path d="M5 3.5v15.6l4.1-3.9 2.7 6.1 2.8-1.2-2.7-6h5.7z" />
              </svg>
            )
          ) : (
            <span className="stage-pointer__touch" />
          )}
        </div>
      </div>
    </div>
  )
}

function distance(a: Point, b: Point): number {
  return Math.hypot(b.x - a.x, b.y - a.y)
}

function lerp(a: Point, b: Point, t: number): Point {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }
}

function clip(text: string): string {
  return text.length > 32 ? `${text.slice(0, 32)}…` : text
}

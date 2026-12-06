import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { useReducedMotion } from 'motion/react'
import { ChevronLeft, ChevronRight } from '@/ds/icons'
import { useDelegateTurn, useDelegateUnread } from '@/features/delegate'
import { useActiveProject } from '@/state/store'
import { lipStretch, parkedEnd, pullSlides, slideTo, useStrip, type StripEnd } from '@/state/strip'
import './StripEdge.css'

/** Sideways scrolling over an edge that slides the columns, like a page swipe but only here, where nothing else scrolls. */
const WHEEL_SLIDES = 40
/** A scroll gesture's events stop coming this long after the fingers lift. */
const WHEEL_REST_MS = 180
/** Holding a dragged file over an edge brings its column in for the drop, like a spring-loaded folder. */
const SPRING_LOAD_MS = 500
/** Less than this between press and release is a click, not a pull. */
const CLICK_SLOP = 4
/** --strip-peek-intent: the pointer rests this long on an edge before the row leans toward it. */
const PEEK_INTENT_MS = 80

/**
 * The column waiting at an edge while the maps' two ends take turns (state/strip.ts). Its own content peeks in at
 * the window's side, veiled and fading out toward it (App.css and MapsView.css draw that); this is the target over
 * it, the whole peek one target. Rest the pointer on it and the whole row of columns leans toward it, nothing covering
 * a neighbour, with a small glass button on it; click it, pull it in, scroll sideways over it, or hold a dragged file
 * on it, and the columns slide over to it. ⌘\ and ⌘J do the same. The Delegate's edge shows a dot when it's working
 * or has news.
 */
export function StripEdges() {
  const parked = useStrip(parkedEnd)
  const [said, setSaid] = useState('')
  const last = useRef(parked)
  // Said once per slide, for VoiceOver: what came into view and where the other went.
  useEffect(() => {
    if (parked === last.current) return
    last.current = parked
    setSaid(parked === 'sidebar' ? 'Delegate in view. The sidebar is at the left edge.' : parked === 'delegate' ? 'Sidebar in view. The Delegate is at the right edge.' : '')
  }, [parked])
  return (
    <>
      {parked && <Edge key={parked} end={parked} />}
      <span className="sr-only" aria-live="polite">
        {said}
      </span>
    </>
  )
}

/**
 * The swipe that slid the columns goes on over whatever slid in, momentum included. Its sideways scrolling is
 * taken until the fingers rest, so it doesn't also scroll that column or go back a page (useHistoryGestures).
 */
function swallowRestOfSwipe() {
  let timer = 0
  const done = () => window.removeEventListener('wheel', onWheel, true)
  const onWheel = (event: WheelEvent) => {
    if (Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return done()
    event.preventDefault()
    window.clearTimeout(timer)
    timer = window.setTimeout(done, WHEEL_REST_MS)
  }
  window.addEventListener('wheel', onWheel, { capture: true, passive: false })
  timer = window.setTimeout(done, WHEEL_REST_MS)
}

function Edge({ end }: { end: StripEnd }) {
  const left = end === 'sidebar'
  const project = useActiveProject()
  const working = useDelegateTurn(project.id).turnId !== undefined && !left
  const unread = useDelegateUnread(project.id) > 0 && !left
  const reduced = useReducedMotion() ?? false
  const [peeking, setPeeking] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const pull = useRef<{ x: number; at: number; pulled: number; velocity: number }>(null)
  const wheel = useRef<{ moved: number; timer?: number }>({ moved: 0 })
  const spring = useRef<number>(undefined)
  const intent = useRef<number>(undefined)
  // An edge that comes in under a resting pointer (a slide by the keyboard, say) waits for the pointer to leave it
  // before the row leans, so it doesn't lean the moment it appears.
  const armed = useRef(true)
  useLayoutEffect(() => {
    armed.current = !button.current?.matches(':hover')
  }, [])

  // The row leans and the window's sides fade on the frame (App.css, MapsView.css), so the peek and the pull are said there.
  const frame = () => button.current?.closest<HTMLElement>('.app__frame')
  const peek = (on: boolean) => {
    window.clearTimeout(intent.current)
    setPeeking(on)
    frame()?.toggleAttribute('data-peeking', on)
  }
  const lean = (px: number) => {
    const el = frame()
    el?.toggleAttribute('data-pulling', px > 0)
    if (px > 0) el?.style.setProperty('--strip-pull', `${px}px`)
    else el?.style.removeProperty('--strip-pull')
  }
  // Before paint, so the row stops leaning in the same frame as the columns start to slide.
  useLayoutEffect(
    () => () => {
      window.clearTimeout(intent.current)
      window.clearTimeout(spring.current)
      const el = document.querySelector<HTMLElement>('.app__frame')
      el?.removeAttribute('data-peeking')
      el?.removeAttribute('data-pulling')
      el?.style.removeProperty('--strip-pull')
    },
    [],
  )

  const slide = () => slideTo(end)
  // Inward is to the right for the left edge and to the left for the right one.
  const inward = (dx: number) => (left ? dx : -dx)

  const onPointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    pull.current = { x: event.clientX, at: event.timeStamp, pulled: 0, velocity: 0 }
    peek(true)
  }
  const onPointerMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const p = pull.current
    if (!p) return
    const pulled = inward(event.clientX - p.x)
    const dt = Math.max(1, event.timeStamp - p.at)
    p.velocity = (pulled - p.pulled) / dt
    p.pulled = pulled
    p.at = event.timeStamp
    if (!reduced) lean(lipStretch(pulled))
  }
  // A press that barely moves is a click (onClick, which the keyboard's Space and Return also send); a pull decides on release.
  const pulledAway = useRef(false)
  const onPointerUp = () => {
    const p = pull.current
    pull.current = null
    lean(0)
    if (!p || Math.abs(p.pulled) < CLICK_SLOP) return
    pulledAway.current = true
    if (pullSlides(p.pulled, p.velocity)) slide()
  }
  const onClick = () => {
    if (pulledAway.current) pulledAway.current = false
    else slide()
  }

  // Not passive, so it can keep the swipe from also going back or forward (useHistoryGestures skips handled wheels).
  useEffect(() => {
    const el = button.current
    if (!el) return
    const onWheel = (event: WheelEvent) => {
      if (Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return
      event.preventDefault()
      const w = wheel.current
      // Fingers moving inward scroll the content the other way: deltaX is negative for the left edge's pull.
      w.moved += -inward(event.deltaX)
      window.clearTimeout(w.timer)
      w.timer = window.setTimeout(() => (w.moved = 0), WHEEL_REST_MS)
      if (w.moved > WHEEL_SLIDES) {
        w.moved = 0
        swallowRestOfSwipe()
        slide()
      }
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  })

  const label = left ? 'Show sidebar' : working ? 'Show Delegate, working' : unread ? 'Show Delegate, new updates' : 'Show Delegate'
  return (
    <button
      ref={button}
      type="button"
      className="strip-edge"
      data-side={left ? 'left' : 'right'}
      data-peeking={peeking || undefined}
      data-working={working || undefined}
      data-unread={unread || undefined}
      aria-label={label}
      aria-keyshortcuts={left ? 'Meta+\\' : 'Meta+J'}
      onPointerEnter={() => {
        window.clearTimeout(intent.current)
        if (!armed.current) return
        intent.current = window.setTimeout(() => peek(true), PEEK_INTENT_MS)
      }}
      onPointerLeave={() => {
        armed.current = true
        if (!pull.current) peek(false)
      }}
      onFocus={(event) => {
        if (!event.currentTarget.matches(':focus-visible')) return
        peek(true)
      }}
      onBlur={() => peek(false)}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onClick={onClick}
      onPointerCancel={() => {
        pull.current = null
        lean(0)
      }}
      onKeyDown={(event) => {
        // A button already clicks on Space and Return; the arrows pointing inward slide too.
        if ((left && event.key === 'ArrowRight') || (!left && event.key === 'ArrowLeft')) slide()
      }}
      onDragEnter={() => {
        peek(true)
        window.clearTimeout(spring.current)
        spring.current = window.setTimeout(slide, SPRING_LOAD_MS)
      }}
      onDragOver={(event) => event.preventDefault()}
      onDragLeave={() => {
        peek(false)
        window.clearTimeout(spring.current)
      }}
      onDrop={() => window.clearTimeout(spring.current)}
    >
      {(working || unread) && <span className="strip-edge__dot" aria-hidden="true" />}
      <span className="strip-edge__button" aria-hidden="true">
        {left ? <ChevronLeft size={16} /> : <ChevronRight size={16} />}
        {(working || unread) && <span className="strip-edge__dot" />}
      </span>
    </button>
  )
}

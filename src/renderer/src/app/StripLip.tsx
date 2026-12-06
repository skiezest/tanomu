import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { useReducedMotion } from 'motion/react'
import { Tooltip } from '@/ds'
import { useDelegateTurn, useDelegateUnread } from '@/features/delegate'
import { useActiveProject } from '@/state/store'
import { lipStretch, parkedEnd, pullSlides, slideTo, useStrip, type StripEnd } from '@/state/strip'
import './StripLip.css'

/** Sideways scrolling over a lip that slides the columns, like a page swipe but only here, where nothing else scrolls. */
const WHEEL_SLIDES = 40
/** A scroll gesture's events stop coming this long after the fingers lift. */
const WHEEL_REST_MS = 180
/** Holding a dragged file over a lip brings its column in for the drop, like a spring-loaded folder. */
const SPRING_LOAD_MS = 500
/** Less than this between press and release is a click, not a pull. */
const CLICK_SLOP = 4

/**
 * The column waiting at an edge while the maps' two ends take turns (state/strip.ts): a thin lip with a grabber,
 * where Slide Over leaves its tab. Click it, pull it in, scroll sideways over it, or hold a dragged file on it, and
 * the columns slide over to it; ⌘\ and ⌘J do the same. The Delegate's lip shows when it's working or has news.
 */
export function StripLips() {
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
      {parked && <Lip key={parked} end={parked} />}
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

function Lip({ end }: { end: StripEnd }) {
  const left = end === 'sidebar'
  const project = useActiveProject()
  const working = useDelegateTurn(project.id).turnId !== undefined && !left
  const unread = useDelegateUnread(project.id) > 0 && !left
  const reduced = useReducedMotion() ?? false
  const [lean, setLean] = useState(0)
  const pull = useRef<{ x: number; at: number; pulled: number; velocity: number }>(null)
  const wheel = useRef<{ moved: number; timer?: number }>({ moved: 0 })
  const spring = useRef<number>(undefined)

  const slide = () => slideTo(end)
  // Inward is to the right for the left lip and to the left for the right one.
  const inward = (dx: number) => (left ? dx : -dx)

  const onPointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    pull.current = { x: event.clientX, at: event.timeStamp, pulled: 0, velocity: 0 }
  }
  const onPointerMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const p = pull.current
    if (!p) return
    const pulled = inward(event.clientX - p.x)
    const dt = Math.max(1, event.timeStamp - p.at)
    p.velocity = (pulled - p.pulled) / dt
    p.pulled = pulled
    p.at = event.timeStamp
    if (!reduced) setLean(lipStretch(pulled))
  }
  // A press that barely moves is a click (onClick, which the keyboard's Space and Return also send); a pull decides on release.
  const pulledAway = useRef(false)
  const onPointerUp = () => {
    const p = pull.current
    pull.current = null
    setLean(0)
    if (!p || Math.abs(p.pulled) < CLICK_SLOP) return
    pulledAway.current = true
    if (pullSlides(p.pulled, p.velocity)) slide()
  }
  const onClick = () => {
    if (pulledAway.current) pulledAway.current = false
    else slide()
  }

  // Not passive, so it can keep the swipe from also going back or forward (useHistoryGestures skips handled wheels).
  const button = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const el = button.current
    if (!el) return
    const onWheel = (event: WheelEvent) => {
      if (Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return
      event.preventDefault()
      const w = wheel.current
      // Fingers moving inward scroll the content the other way: deltaX is negative for the left lip's pull.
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

  useEffect(() => () => window.clearTimeout(spring.current), [])

  const label = left ? 'Show sidebar' : working ? 'Show Delegate, working' : unread ? 'Show Delegate, new updates' : 'Show Delegate'
  return (
    <Tooltip label={left ? 'Show sidebar' : 'Show Delegate'} shortcut={left ? 'mod+\\' : 'mod+j'} side={left ? 'right' : 'left'}>
      <button
        ref={button}
        type="button"
        className="strip-lip"
        data-side={left ? 'left' : 'right'}
        data-working={working || undefined}
        data-unread={unread || undefined}
        aria-label={label}
        style={{ ['--lip-lean' as string]: `${lean}px` }}
        data-pulling={lean > 0 || undefined}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onClick={onClick}
        onPointerCancel={() => {
          pull.current = null
          setLean(0)
        }}
        onKeyDown={(event) => {
          // A button already clicks on Space and Return; the arrows pointing inward slide too.
          if ((left && event.key === 'ArrowRight') || (!left && event.key === 'ArrowLeft')) slide()
        }}
        onDragEnter={() => {
          window.clearTimeout(spring.current)
          spring.current = window.setTimeout(slide, SPRING_LOAD_MS)
        }}
        onDragOver={(event) => event.preventDefault()}
        onDragLeave={() => window.clearTimeout(spring.current)}
        onDrop={() => window.clearTimeout(spring.current)}
      >
        <span className="strip-lip__grabber" aria-hidden="true" />
        {(working || unread) && <span className="strip-lip__dot" aria-hidden="true" />}
      </button>
    </Tooltip>
  )
}

import type { CSSProperties } from 'react'
import type { StageAction } from '@shared/bridge'
import { toBox, type Fit } from './fit'
import { arcPath, endOf, heading, isFresh, isStroke, scrollDirection, travelDuration } from './pointer'
import { TRAIL_LIFETIME_MS, markerOpacity } from './trail'
import { Typed } from './Typed'

/**
 * What the agent left behind on the Stage, one mark per kind of action: a dot
 * and ripple for a tap or click, a thick ring for a long press, a stroke with
 * an arrowhead for a swipe or drag, a capsule for a scroll, the words it typed. Faint
 * arcs retrace the pointer's path. A mark plays its entrance once, when the
 * pointer lands (`hidden`: the one it's travelling to and those queued behind it), then fades by
 * itself with CSS, so nothing re-renders while it fades.
 */
export function StageMarkers({ trail, fit, hidden = [] }: { trail: StageAction[]; fit: Fit; hidden?: readonly string[] }) {
  const pointed = trail.filter((action) => action.x !== undefined && action.y !== undefined && !hidden.includes(action.id))
  const agent = pointed.filter((action) => action.by === 'agent')
  const now = Date.now()
  const style = { ['--stage-marker-life' as string]: `${TRAIL_LIFETIME_MS}ms` }

  return (
    <div className="stage-markers" style={style} aria-hidden>
      <svg className="stage-markers__lines" width="100%" height="100%">
        {agent.slice(1).map((action, index) => (
          <path key={action.id} className="stage-markers__path" d={arcPath(toBox(endOf(agent[index]), fit), toBox({ x: action.x!, y: action.y! }, fit))} style={fadeFrom(action, now)} />
        ))}
        {pointed
          .filter(isStroke)
          .map((action) => (
            <SwipeMark key={action.id} action={action} fit={fit} play={isFresh(action, now)} now={now} />
          ))}
      </svg>
      {pointed.map((action, index) => {
        const at = toBox({ x: action.x!, y: action.y! }, fit)
        const play = isFresh(action, now)
        const direction = scrollDirection(action.label)
        return (
          <span
            key={action.id}
            className="stage-marker"
            data-kind={action.kind}
            data-by={action.by}
            data-newest={index === pointed.length - 1 || undefined}
            data-play={play || undefined}
            style={{ left: at.x, top: at.y, ...fadeFrom(action, now) }}
          >
            <span className="stage-marker__body" style={{ opacity: markerOpacity(action, index, pointed.length, now) }}>
              {action.kind === 'scroll' ? (
                <span className="stage-marker__scroll" style={{ ['--dx' as string]: direction.x, ['--dy' as string]: direction.y, ['--turn' as string]: `${heading({ x: 0, y: 0 }, direction) - 90}deg` } as CSSProperties}>
                  <svg viewBox="0 0 12 12" width="12" height="12">
                    <path d="M3.5 5l2.5 2.5L8.5 5" />
                  </svg>
                </span>
              ) : (
                <>
                  <span className="stage-marker__dot" />
                  {action.kind === 'press' && (
                    <svg className="stage-marker__hold" viewBox="0 0 32 32" width="32" height="32">
                      <circle cx="16" cy="16" r="13" pathLength={1} />
                    </svg>
                  )}
                  {play && (action.kind === 'click' || action.kind === 'tap' || action.kind === 'press') && <span className="stage-marker__ripple" />}
                </>
              )}
              {action.kind === 'type' && action.label && (
                <span className="stage-marker__label">
                  <Typed text={clip(action.label)} play={play} />
                </span>
              )}
            </span>
          </span>
        )
      })}
    </div>
  )
}

/** A swipe's stroke, drawn along with the finger's drag (same duration), with an arrowhead at its end. */
function SwipeMark({ action, fit, play, now }: { action: StageAction; fit: Fit; play: boolean; now: number }) {
  const from = toBox({ x: action.x!, y: action.y! }, fit)
  const to = toBox({ x: action.toX!, y: action.toY! }, fit)
  const length = Math.hypot(to.x - from.x, to.y - from.y)
  const angle = heading(from, to)
  const style = {
    ...fadeFrom(action, now),
    ['--length' as string]: length,
    ['--drag' as string]: `${travelDuration(length)}ms`,
  } as CSSProperties
  return (
    <g className="stage-swipe" data-play={play || undefined} data-by={action.by} style={style}>
      <line className="stage-swipe__glow" x1={from.x} y1={from.y} x2={to.x} y2={to.y} />
      <line className="stage-swipe__core" x1={from.x} y1={from.y} x2={to.x} y2={to.y} />
      <path className="stage-swipe__head" d="M-7 -5.5L0 0L-7 5.5" transform={`translate(${to.x} ${to.y}) rotate(${angle})`} />
    </g>
  )
}

/** Starts the fade part-way through for markers that were already on screen before a re-render. */
function fadeFrom(action: StageAction, now: number) {
  return { animationDelay: `${-Math.max(0, now - action.at)}ms` }
}

function clip(text: string): string {
  return text.length > 28 ? `${text.slice(0, 28)}…` : text
}

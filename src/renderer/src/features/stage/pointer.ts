import type { StageAction } from '@shared/bridge'
import { pointer as timing } from '../../ds/motion'

/**
 * The geometry and timing of the agent's pointer on the Stage: the arc it travels
 * between two steps, how long that takes, and where effects without a point of
 * their own (a key press, typing into the simulator) appear. Pure, so it's
 * tested on its own (pointer.test.ts); StagePointer animates it.
 */

export interface Point {
  x: number
  y: number
}

/** How far the arc bows out, as a share of the distance travelled, and at most. */
const ARC_SHARE = 0.16
const ARC_MAX = 56
/** The wind-up before travel: a share of the distance, and at most. */
const WIND_UP_SHARE = 0.03
const WIND_UP_MAX = 5
/** The lean into travel, in degrees, reached on hops this long or longer. */
const TILT_MAX = 9
const TILT_FULL_AT = 240
/** Extra travel time per pixel, on top of the minimum. */
const TRAVEL_PER_PX = 0.18
/** An action older than this when it reaches the screen is placed, not replayed. */
export const FRESH_MS = 1200

/**
 * The control point of the arc from `from` to `to`: off to one side of the
 * straight line, so the pointer travels like a hand rather than a ruler. Arcs
 * always bow upward (or left on a vertical move), so a back-and-forth looks
 * deliberate instead of random.
 */
export function arcControl(from: Point, to: Point): Point {
  const dx = to.x - from.x
  const dy = to.y - from.y
  const distance = Math.hypot(dx, dy)
  if (distance < 1) return { ...from }
  let nx = -dy / distance
  let ny = dx / distance
  if (ny > 0 || (ny === 0 && nx > 0)) {
    nx = -nx
    ny = -ny
  }
  const bow = Math.min(ARC_MAX, distance * ARC_SHARE)
  return { x: (from.x + to.x) / 2 + nx * bow, y: (from.y + to.y) / 2 + ny * bow }
}

/** A point `t` (0–1) of the way along the quadratic arc. */
export function arcPoint(from: Point, control: Point, to: Point, t: number): Point {
  const u = 1 - t
  return {
    x: u * u * from.x + 2 * u * t * control.x + t * t * to.x,
    y: u * u * from.y + 2 * u * t * control.y + t * t * to.y,
  }
}

/** The same arc as an SVG path, for the trail line that shows where the pointer went. */
export function arcPath(from: Point, to: Point): string {
  const c = arcControl(from, to)
  const r = (n: number) => Math.round(n * 10) / 10
  return `M${r(from.x)} ${r(from.y)}Q${r(c.x)} ${r(c.y)} ${r(to.x)} ${r(to.y)}`
}

/** How long a hop of `distance` pixels takes: quick for short hops, capped for long ones. */
export function travelDuration(distance: number): number {
  return Math.round(Math.min(timing.travelMax, timing.travelMin + Math.max(0, distance) * TRAVEL_PER_PX))
}

/** The small step back, opposite to where it's heading, before it sets off. */
export function windUp(from: Point, to: Point): Point {
  const dx = to.x - from.x
  const dy = to.y - from.y
  const distance = Math.hypot(dx, dy)
  if (distance < 1) return { x: 0, y: 0 }
  const back = Math.min(WIND_UP_MAX, distance * WIND_UP_SHARE)
  // `+ 0` turns -0 into 0, so a level move winds up level.
  return { x: (-dx / distance) * back + 0, y: (-dy / distance) * back + 0 }
}

/** How far it leans into the move, in degrees: right is positive, more for longer hops. */
export function tilt(from: Point, to: Point): number {
  const dx = to.x - from.x
  const distance = Math.hypot(dx, to.y - from.y)
  if (distance < 1) return 0
  const amount = (dx / distance) * TILT_MAX * Math.min(1, distance / TILT_FULL_AT)
  return Math.round(amount * 10) / 10
}

/** The direction of travel in degrees (0 is right, 90 is down), for stretching the fingertip along it. */
export function heading(from: Point, to: Point): number {
  return Math.round((Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI)
}

/** Ease in and out (cubic): slow off the mark, quick in the middle, gentle on arrival. */
export function easeInOut(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2
}

/** Ease out (cubic), for the wind-up and the drag of a swipe. */
export function easeOut(t: number): number {
  return 1 - (1 - t) ** 3
}

/** Whether an action moves from its point to another (a swipe on the phone, a drag in a window). */
export function isStroke(action: Pick<StageAction, 'kind' | 'toX' | 'toY'>): boolean {
  return (action.kind === 'swipe' || action.kind === 'drag') && action.toX !== undefined && action.toY !== undefined
}

/** Where an action leaves the pointer: the end of a swipe or drag, else its point. */
export function endOf(action: Pick<StageAction, 'kind' | 'x' | 'y' | 'toX' | 'toY'>): Point {
  if (isStroke(action)) return { x: action.toX!, y: action.toY! }
  return { x: action.x ?? 0, y: action.y ?? 0 }
}

/** Whether an action should play, or just be placed (it happened a while ago, e.g. on another tab). */
export function isFresh(action: Pick<StageAction, 'at'>, now: number): boolean {
  return now - action.at < FRESH_MS
}

/** The unit direction of a scroll, from its label ("down", "up", "left", "right"). */
export function scrollDirection(label?: string): Point {
  switch (label) {
    case 'up':
      return { x: 0, y: -1 }
    case 'left':
      return { x: -1, y: 0 }
    case 'right':
      return { x: 1, y: 0 }
    default:
      return { x: 0, y: 1 }
  }
}

/**
 * The actions in `recent` (oldest first) that came after the one last handled.
 * When that one has already dropped out of `recent`, more arrived than it holds,
 * so all of them are new.
 */
export function unseenActions<A extends { id: string }>(recent: readonly A[], handled: string | undefined): A[] {
  if (handled === undefined) return [...recent]
  const index = recent.findIndex((action) => action.id === handled)
  return index >= 0 ? recent.slice(index + 1) : [...recent]
}

/**
 * Takes the next step for the pointer to play from its queue. Steps that have
 * gone stale while it was busy (a batch of steps outran it) are skipped, their
 * marks showing on their own, but the last one always plays, so the pointer ends
 * where the agent is. `hurry` says more are waiting, to play this one quicker.
 */
export function nextStep<A extends Pick<StageAction, 'at'>>(queue: A[], now: number): { step: A; hurry: boolean } | undefined {
  while (queue.length > 1 && !isFresh(queue[0], now)) queue.shift()
  const step = queue.shift()
  return step && { step, hurry: queue.length > 0 }
}

/** Travel time when more steps are waiting: quicker, so a batch of steps doesn't leave the pointer behind. */
export function hurriedTravel(distance: number): number {
  return Math.round(Math.max(timing.travelMin * 0.6, travelDuration(distance) * 0.6))
}

/** How long typed text takes to appear, letter by letter, capped so long text doesn't drag. */
export function revealDuration(text: string): number {
  return Math.min(timing.typeReveal, text.length * 24)
}

/**
 * Where an effect without a point of its own appears (a key press, text typed
 * into the simulator): beside the pointer when it's on screen, otherwise low
 * and centred on the surface, where a keyboard would be.
 */
export function anchorFor(pointer: Point | undefined, screen: { left: number; top: number; width: number; height: number }): Point {
  if (pointer) return pointer
  return { x: screen.left + screen.width / 2, y: screen.top + screen.height * 0.82 }
}

const MODIFIERS: Record<string, string> = { meta: '⌘', cmd: '⌘', command: '⌘', control: '⌃', ctrl: '⌃', alt: '⌥', option: '⌥', shift: '⇧' }
const KEYS: Record<string, string> = {
  enter: '↵ Return',
  return: '↵ Return',
  tab: '⇥ Tab',
  escape: 'Esc',
  esc: 'Esc',
  backspace: '⌫',
  delete: '⌦',
  arrowup: '↑',
  arrowdown: '↓',
  arrowleft: '←',
  arrowright: '→',
  ' ': 'Space',
  space: 'Space',
  pageup: 'Page Up',
  pagedown: 'Page Down',
  home: 'Home',
  end: 'End',
}

/** A key as it's printed on a key cap: "Meta+A" → "⌘A", "Enter" → "↵ Return". */
export function keyLabel(key: string): string {
  if (key === '+') return '+'
  const parts = key.split('+').filter(Boolean)
  const main = parts.pop() ?? key
  const mods = parts.map((part) => MODIFIERS[part.toLowerCase()] ?? part).join('')
  const named = KEYS[main.toLowerCase()] ?? (main.length === 1 ? main.toUpperCase() : main)
  return `${mods}${named}`
}

/**
 * Back and forward from the mouse and the trackpad, read the way a browser reads them.
 * Pure: useHistoryGestures feeds it the DOM's events.
 */
export type Direction = 'back' | 'forward'

/** The mouse's side buttons: MouseEvent.button 3 is Back and 4 is Forward. */
export function sideButton(button: number): Direction | undefined {
  return button === 3 ? 'back' : button === 4 ? 'forward' : undefined
}

/** Wheel events further apart than this (ms) start a new gesture. A trackpad's momentum keeps them closer. */
export const GESTURE_GAP = 200
/** How far (px) the fingers travel before the gesture is read as a swipe or a scroll. */
const INTENT = 12
/** How far (px) sideways a swipe travels before it goes. */
export const SWIPE_DISTANCE = 120
/** Sideways has to outweigh up-and-down this many times over. */
const SIDEWAYS = 2

export interface Swipe {
  /** When the gesture's latest wheel event came. */
  at: number
  dx: number
  dy: number
  /** Unread until the fingers travel INTENT; then a scroll (left alone), a swipe toward an edge, or done (it went). */
  phase: 'unread' | 'scroll' | 'swipe' | 'done'
  /** The way the swipe was read as going: what it was checked against. */
  way?: 'left' | 'right'
}

export interface WheelSample {
  at: number
  dx: number
  dy: number
  /** Whether something under the pointer can still scroll that way; then the gesture is its scroll. */
  scrolls(way: 'left' | 'right'): boolean
}

/**
 * Follows a two-finger swipe through its wheel events, like Safari's Swipe between pages:
 * sideways over nothing that can scroll that way goes back (scrolling past the left edge)
 * or forward, once per gesture. A gesture that starts as a scroll stays one, so scrolling
 * the board to its edge never turns into going back.
 */
export function trackSwipe(swipe: Swipe | undefined, sample: WheelSample): { swipe: Swipe; go?: Direction } {
  const next: Swipe =
    !swipe || sample.at - swipe.at > GESTURE_GAP
      ? { at: sample.at, dx: sample.dx, dy: sample.dy, phase: 'unread' }
      : { ...swipe, at: sample.at, dx: swipe.dx + sample.dx, dy: swipe.dy + sample.dy }
  const sideways = Math.abs(next.dx) > Math.abs(next.dy) * SIDEWAYS
  const way = next.dx < 0 ? 'left' : 'right'

  if (next.phase === 'unread' && Math.hypot(next.dx, next.dy) >= INTENT) {
    const swiping = sideways && !sample.scrolls(way)
    next.phase = swiping ? 'swipe' : 'scroll'
    if (swiping) next.way = way
  }
  if (next.phase === 'swipe' && sideways && way === next.way && Math.abs(next.dx) >= SWIPE_DISTANCE) {
    return { swipe: { ...next, phase: 'done' }, go: way === 'left' ? 'back' : 'forward' }
  }
  return { swipe: next }
}

/** A text field, reduced to what decides whether leaving it loses text. */
export interface Field {
  /** input, textarea, select, or an editable region (contenteditable, CodeMirror). */
  kind: 'input' | 'textarea' | 'select' | 'editable'
  /** An input's type attribute. */
  type?: string
  text: string
  /** Marked data-keeps-text: its text is saved as you type, kept as a draft, or saved on blur. */
  keeps: boolean
}

const TEXT_INPUTS = new Set(['text', 'search', 'url', 'email', 'password', 'tel', 'number'])

/** Whether going elsewhere would throw away what is typed in this field. */
export function losesText(field: Field): boolean {
  if (field.keeps || field.kind === 'select' || !field.text.trim()) return false
  return field.kind !== 'input' || TEXT_INPUTS.has(field.type ?? 'text')
}

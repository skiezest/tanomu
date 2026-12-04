import type { StageAction } from '@shared/bridge'
import { keyLabel } from './pointer'

/** How long a marker stays on the Stage before it has faded out. */
export const TRAIL_LIFETIME_MS = 6000
/** Markers kept at once; older ones drop off even if they haven't faded. */
export const TRAIL_LENGTH = 8

/** Adds an action to a trail, dropping faded and surplus markers. Newest last. */
export function addToTrail(trail: readonly StageAction[], action: StageAction, now: number): StageAction[] {
  if (trail.some((existing) => existing.id === action.id)) return [...trail]
  return pruneTrail([...trail, action], now)
}

export function pruneTrail(trail: readonly StageAction[], now: number): StageAction[] {
  return trail.filter((action) => now - action.at < TRAIL_LIFETIME_MS).slice(-TRAIL_LENGTH)
}

/** A marker's opacity: full for the newest, fading with age and with its place in the trail. */
export function markerOpacity(action: StageAction, index: number, length: number, now: number): number {
  const age = Math.min(1, Math.max(0, (now - action.at) / TRAIL_LIFETIME_MS))
  const rank = length <= 1 ? 1 : 0.35 + (0.65 * index) / (length - 1)
  return Math.round((1 - age * age) * rank * 100) / 100
}

/** The trail's points in order, for the faint line joining them. Actions without a point (keys, navigation) are skipped. */
export function trailPoints(trail: readonly StageAction[]): { x: number; y: number }[] {
  return trail.flatMap((action) => (action.x === undefined || action.y === undefined ? [] : [{ x: action.x, y: action.y }]))
}

/** A short past-tense line for an action, for the breadcrumb under the Stage. */
export function describeAction(action: StageAction): string {
  const who = action.by === 'user' ? 'You ' : ''
  const quote = (text = '') => `“${text.length > 24 ? `${text.slice(0, 24)}…` : text}”`
  const lower = (text: string) => (who ? text.toLowerCase() : text)
  switch (action.kind) {
    case 'click':
      return `${who}${lower('Clicked')}`
    case 'tap':
      return `${who}${lower('Tapped')}`
    case 'press':
      return `${who}${lower('Long-pressed')}`
    case 'type':
      return `${who}${lower('Typed')} ${quote(action.label)}`
    case 'paste':
      return `${who}${lower('Pasted')} ${quote(action.label)}`
    case 'key':
      return `${who}${lower('Pressed')} ${action.label ? keyLabel(action.label) : ''}`.trim()
    case 'scroll':
      return `${who}${lower('Scrolled')} ${action.label ?? ''}`.trim()
    case 'swipe':
      return `${who}${lower('Swiped')}`
    case 'drag':
      return `${who}${lower('Dragged')}`
    case 'navigate':
      return `${who}${lower('Opened')} ${shortUrl(action.label ?? '')}`.trim()
    case 'screenshot':
      return `${who}${lower('Took a screenshot')}`
  }
}

/** "http://localhost:5173/settings?tab=1" → "localhost:5173/settings". */
export function shortUrl(url: string): string {
  if (!URL.canParse(url)) return url
  const parsed = new URL(url)
  if (parsed.protocol === 'about:') return url
  if (parsed.protocol === 'file:') return parsed.pathname.split('/').pop() || url
  return `${parsed.host}${parsed.pathname === '/' ? '' : parsed.pathname}`
}

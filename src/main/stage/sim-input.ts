/**
 * Input for the iOS Simulator. `simctl` can screenshot but not tap, so taps,
 * swipes and typing go through AXe (a single binary: `brew install
 * cameroncooke/axe/axe`) or Meta's idb, whichever is installed. Both take
 * coordinates in points. Pure command builders; see sim-input.test.ts.
 */

export type SimInputTool = 'axe' | 'idb'

/** Tried in this order: AXe needs no companion process, idb does. */
export const SIM_INPUT_TOOLS: SimInputTool[] = ['axe', 'idb']

export const NO_SIM_INPUT =
  "Tanomu can't tap the simulator yet: it needs AXe or idb. Install one yourself if you can (`brew install cameroncooke/axe/axe`, or `brew install facebook/fb/idb-companion` and `pip install fb-idb`) rather than asking the user to. Until then, use XCUITest or the app's own deep links to navigate."

type Command = [command: string, args: string[]]

const n = (value: number) => String(Math.round(value))

/** A tap held this long or longer (seconds) is a long press. */
export const LONG_PRESS_S = 0.4

/** A tap, or a long press when `hold` (seconds) is at least LONG_PRESS_S. */
export function tapCommand(tool: SimInputTool, udid: string, x: number, y: number, hold?: number): Command {
  if (hold !== undefined && hold >= LONG_PRESS_S) {
    const seconds = String(Math.min(5, hold))
    return tool === 'axe'
      ? ['axe', ['touch', '-x', n(x), '-y', n(y), '--down', '--up', '--delay', seconds, '--udid', udid]]
      : ['idb', ['ui', 'tap', n(x), n(y), '--duration', seconds, '--udid', udid]]
  }
  return tool === 'axe' ? ['axe', ['tap', '-x', n(x), '-y', n(y), '--udid', udid]] : ['idb', ['ui', 'tap', n(x), n(y), '--udid', udid]]
}

export function swipeCommand(
  tool: SimInputTool,
  udid: string,
  swipe: { fromX: number; fromY: number; toX: number; toY: number; duration?: number },
): Command {
  const duration = String(Math.min(5, Math.max(0.05, swipe.duration ?? 0.3)))
  return tool === 'axe'
    ? ['axe', ['swipe', '--start-x', n(swipe.fromX), '--start-y', n(swipe.fromY), '--end-x', n(swipe.toX), '--end-y', n(swipe.toY), '--duration', duration, '--udid', udid]]
    : ['idb', ['ui', 'swipe', n(swipe.fromX), n(swipe.fromY), n(swipe.toX), n(swipe.toY), '--duration', duration, '--udid', udid]]
}

export function typeCommand(tool: SimInputTool, udid: string, text: string): Command {
  return tool === 'axe' ? ['axe', ['type', text, '--udid', udid]] : ['idb', ['ui', 'text', text, '--udid', udid]]
}

/**
 * Screen scale of a simulator from its screenshot size, to turn pixels into the
 * points that taps use. Current iPhones with 3x screens are 1080–1320px wide;
 * 2x iPhones are narrower and iPads (2x) start at 1488px.
 */
export function screenScale(pixelWidth: number, pixelHeight: number): number {
  const short = Math.min(pixelWidth, pixelHeight)
  return short >= 1000 && short < 1450 ? 3 : 2
}

export function pointSize(pixelWidth: number, pixelHeight: number): { width: number; height: number } {
  const scale = screenScale(pixelWidth, pixelHeight)
  return { width: Math.round(pixelWidth / scale), height: Math.round(pixelHeight / scale) }
}

/** Checks a point against the screen (in points) so a bad tap fails with a reason instead of missing silently. */
export function checkPoint(x: number, y: number, screen?: { width: number; height: number }): void {
  if (![x, y].every((v) => Number.isFinite(v) && v >= 0)) throw new Error('x and y must be non-negative numbers, in points.')
  if (screen && (x > screen.width || y > screen.height)) {
    throw new Error(`(${x}, ${y}) is off the screen, which is ${screen.width}x${screen.height} points. Coordinates are in points, not pixels.`)
  }
}

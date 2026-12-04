/**
 * Argument handling for the Stage tools, shared by the MCP server (which can't
 * import Electron) and main. Pure functions; see args.test.ts.
 */

/**
 * Where to act: a point in the page's viewport, a CSS selector, a ref from
 * scop_browser_read (a selector that remembers its ref), or an element's name
 * (its label, placeholder or visible text).
 */
export type ClickTarget = { x: number; y: number } | { selector: string; ref?: string } | { name: string }

const LOCAL_HOST = /^(localhost|127\.\d+\.\d+\.\d+|0\.0\.0\.0|\[::1\]|[\w-]+\.local|[\w-]+\.test)(:\d+)?(\/|$)/i
const ALLOWED_SCHEMES = new Set(['http:', 'https:', 'file:', 'about:'])

/**
 * Turns what an agent (or the user's address field) writes into a URL to open:
 * "localhost:5173" → http, "example.com/a" → https, "/abs/path.html" → file.
 */
export function normalizeUrl(input: string): string {
  const text = input.trim()
  if (!text) throw new Error('Give a URL to open, like http://localhost:5173.')
  if (text.startsWith('/')) return new URL(`file://${text}`).href
  if (/^[a-z][a-z\d+.-]*:\/\//i.test(text) || /^about:/i.test(text)) {
    const url = new URL(text)
    if (!ALLOWED_SCHEMES.has(url.protocol)) throw new Error(`Tanomu's browser opens http, https and file URLs, not ${url.protocol}`)
    return url.href
  }
  if (/^[a-z][a-z\d+.-]*:/i.test(text) && !/^[\w.-]+:\d+/.test(text)) {
    throw new Error(`Tanomu's browser opens http, https and file URLs, not ${text.split(':')[0]}:`)
  }
  return new URL(`${LOCAL_HOST.test(text) ? 'http' : 'https'}://${text}`).href
}

/** A ref from scop_browser_read ("e12") or its bracketed form ("[e12]"). */
const REF = /^\[?(e\d+)\]?$/

export interface TargetArgs {
  x?: number
  y?: number
  selector?: string
  ref?: string
  name?: string
}

/** One step in the agent's browser (scop_browser_act, and each single action tool). */
export type BrowserStep =
  | ({ action: 'click'; double?: boolean } & TargetArgs)
  | ({ action: 'type'; text: string; submit?: boolean; replace?: boolean } & Omit<TargetArgs, 'x' | 'y'>)
  | { action: 'key'; key: string }
  | { action: 'scroll'; dx?: number; dy?: number; x?: number; y?: number }
  | { action: 'wait'; text?: string; ms?: number }

/** Validates a target: exactly one of a point, a selector, a ref or a name. */
export function parseClickTarget(args: TargetArgs): ClickTarget {
  const hasPoint = args.x !== undefined || args.y !== undefined
  const given = [hasPoint, !!args.selector?.trim(), !!args.ref?.trim(), !!args.name?.trim()].filter(Boolean).length
  if (given !== 1) throw new Error('Give exactly one of: x and y, a selector, a ref from scop_browser_read, or the name of the element.')
  if (hasPoint) {
    if (!isCoordinate(args.x) || !isCoordinate(args.y)) throw new Error('x and y must both be numbers, in CSS pixels of the page viewport.')
    return { x: Math.round(args.x), y: Math.round(args.y) }
  }
  if (args.ref) return { selector: refSelector(args.ref), ref: REF.exec(args.ref.trim())![1] }
  if (args.name) return { name: args.name.trim() }
  return { selector: args.selector!.trim() }
}

/** Whether any target was given (typing may go to the focused field instead). */
export function hasTarget(args: TargetArgs): boolean {
  return args.x !== undefined || args.y !== undefined || !!args.selector?.trim() || !!args.ref?.trim() || !!args.name?.trim()
}

/** How a target reads in an answer: "e12", "\"Sign in\"", "#go", "(10, 20)". */
export function describeTarget(target: ClickTarget): string {
  if ('x' in target) return `(${target.x}, ${target.y})`
  if ('name' in target) return JSON.stringify(target.name)
  return target.ref ?? target.selector
}

export function refSelector(ref: string): string {
  const match = REF.exec(ref.trim())
  if (!match) throw new Error(`"${ref}" isn't a ref. Refs look like e12; get them from scop_browser_read.`)
  return `[data-scop-ref="${match[1]}"]`
}

function isCoordinate(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

/** Viewport presets the agent can ask for when opening a page. */
export const VIEWPORTS = {
  desktop: { width: 1280, height: 800 },
  tablet: { width: 820, height: 1180 },
  mobile: { width: 390, height: 844 },
} as const
export type ViewportName = keyof typeof VIEWPORTS

export function parseViewport(args: { viewport?: string; width?: number; height?: number }): { width: number; height: number } | undefined {
  if (args.width !== undefined || args.height !== undefined) {
    const width = clampSize(args.width ?? VIEWPORTS.desktop.width)
    const height = clampSize(args.height ?? VIEWPORTS.desktop.height)
    return { width, height }
  }
  if (!args.viewport) return undefined
  const preset = VIEWPORTS[args.viewport as ViewportName]
  if (!preset) throw new Error(`Unknown viewport "${args.viewport}". Use desktop, tablet or mobile, or give width and height.`)
  return { ...preset }
}

function clampSize(value: number): number {
  if (!Number.isFinite(value)) throw new Error('width and height must be numbers.')
  return Math.min(2560, Math.max(240, Math.round(value)))
}

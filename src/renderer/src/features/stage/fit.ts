import { deviceGeometry, type DeviceMatch } from '../../ds/device'

/** Where a surface of `content` size sits when fitted (contain, centered) inside `box`. */
export interface Fit {
  left: number
  top: number
  width: number
  height: number
  /** Screen pixels per surface unit. */
  scale: number
}

export function fitInside(box: { width: number; height: number }, content: { width: number; height: number }): Fit {
  if (box.width <= 0 || box.height <= 0 || content.width <= 0 || content.height <= 0) return { left: 0, top: 0, width: 0, height: 0, scale: 0 }
  const scale = Math.min(box.width / content.width, box.height / content.height)
  const width = content.width * scale
  const height = content.height * scale
  return { left: (box.width - width) / 2, top: (box.height - height) / 2, width, height, scale }
}

/** A point in the box (e.g. a click) in surface coordinates, or null when it falls outside the surface. */
export function toSurface(point: { x: number; y: number }, fit: Fit): { x: number; y: number } | null {
  if (fit.scale === 0) return null
  const x = (point.x - fit.left) / fit.scale
  const y = (point.y - fit.top) / fit.scale
  if (x < 0 || y < 0 || x > fit.width / fit.scale || y > fit.height / fit.scale) return null
  return { x: Math.round(x), y: Math.round(y) }
}

/** A surface point (e.g. the agent's click) in box pixels, for drawing its marker. */
export function toBox(point: { x: number; y: number }, fit: Fit): { x: number; y: number } {
  return { x: fit.left + point.x * fit.scale, y: fit.top + point.y * fit.scale }
}

/** Room left around a framed surface, so its edge and shadow don't touch the pane. */
export const DEVICE_MARGIN = 20
/** Room kept under a framed surface for its caption (the device, or the page and its size). */
export const CAPTION_SPACE = 30
/** The browser window's bar, which holds the address field, above the page. */
export const WINDOW_BAR = 36

export interface DevicePlacement {
  /** The device's screen: where the surface is drawn, and what input maps through. */
  screen: Fit
  /** The whole device, in box pixels. */
  outer: { left: number; top: number; width: number; height: number }
  /** The screen's corner radius in box pixels. */
  radius: number
}

/** Fits a simulator surface of `size` points, framed as `match`, inside `box`, keeping `below` pixels free under it. */
export function fitDevice(box: { width: number; height: number }, size: { width: number; height: number }, match: DeviceMatch, below = 0): DevicePlacement {
  const geometry = deviceGeometry(match, size.width, size.height)
  const inner = { width: box.width - DEVICE_MARGIN * 2, height: box.height - DEVICE_MARGIN * 2 - below }
  const outer = fitInside(inner, geometry.outer)
  const left = outer.left + DEVICE_MARGIN
  const top = outer.top + DEVICE_MARGIN
  const { scale } = outer
  return {
    screen: { left: left + geometry.screen.left * scale, top: top + geometry.screen.top * scale, width: size.width * scale, height: size.height * scale, scale },
    outer: { left, top, width: outer.width, height: outer.height },
    radius: geometry.screen.radius * scale,
  }
}

/**
 * Fits a page of `size` CSS pixels inside `box` as a browser window: the page
 * under a WINDOW_BAR-high bar, the two centred together, `below` pixels kept
 * free under them. `radius` is the window's corner, which the page's lower
 * corners follow.
 */
export function fitWindow(box: { width: number; height: number }, size: { width: number; height: number }, radius: number, below = 0): DevicePlacement {
  const inner = { width: box.width - DEVICE_MARGIN * 2, height: box.height - DEVICE_MARGIN * 2 - below - WINDOW_BAR }
  const page = fitInside(inner, size)
  const left = page.left + DEVICE_MARGIN
  const top = page.top + DEVICE_MARGIN
  return {
    screen: { ...page, left, top: top + WINDOW_BAR },
    outer: { left, top, width: page.width, height: page.height + WINDOW_BAR },
    radius,
  }
}

/**
 * Fits a captured Mac window of `size` inside `box`: centred, `below` pixels kept
 * free under it, its own corners rounded to `radius` (its title bar is part of the capture).
 */
export function fitMacWindow(box: { width: number; height: number }, size: { width: number; height: number }, radius: number, below = 0): DevicePlacement {
  const inner = fitInside({ width: box.width - DEVICE_MARGIN * 2, height: box.height - DEVICE_MARGIN * 2 - below }, size)
  const screen = { ...inner, left: inner.left + DEVICE_MARGIN, top: inner.top + DEVICE_MARGIN }
  return { screen, outer: { left: screen.left, top: screen.top, width: screen.width, height: screen.height }, radius }
}

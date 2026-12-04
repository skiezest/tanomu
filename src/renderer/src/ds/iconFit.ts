/**
 * Fits an icon drawn on the 24 grid to the size it renders at, in device pixels.
 *
 * Scaling 24 units to 12, 14 or 16 pixels leaves strokes straddling pixel boundaries,
 * and the anti-aliasing turns a white line grey and soft. So every point of the path is
 * moved, by half a device pixel at most, to where the stroke's outer edge (the one facing
 * away from the middle of the icon) lies exactly on a pixel boundary. The silhouette is
 * then hard-edged at any stroke width; a width that is not a whole number of device
 * pixels keeps its one soft edge on the inside, where it reads as weight, not blur.
 * Mirrored points move in mirror, so shapes stay symmetric.
 */

const GRID = 24

/**
 * Glyphs are drawn on the 3.5–20.5 frame and enlarged about the middle when fitted, so
 * the live area is 19 of 24 units and an icon holds its own next to a line of text.
 */
export const LIVE_SCALE = 1.12

/**
 * Stroke width in CSS pixels for an icon of `size` pixels: about 9% of the size, in
 * quarter pixels. That is the stem of the Inter text the icon sits next to (1.25px for a
 * 14px icon by 13px text) and the 1.5px at 16px that most interface sets settle on.
 */
export function strokeFor(size: number): number {
  if (size < 16) return 1.25
  if (size < 20) return 1.5
  if (size < 28) return 1.75
  return 2
}

/** Where a coordinate (in CSS px, on an icon `size` wide) should sit for a crisp outer edge. */
export function snap(px: number, size: number, stroke: number, dpr: number): number {
  const step = 1 / dpr
  // The middle, on a device pixel boundary.
  const mid = Math.round(size / 2 / step) * step
  const d = (px - mid) / step
  const half = (stroke * dpr) / 2
  // Distance from the middle such that (distance + half the stroke) is whole device pixels.
  const m = Math.round(Math.abs(d) + half) - half
  return mid + (d < 0 ? -m : m) * step
}

const ARGS: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, A: 7, C: 6, S: 4, Z: 0 }
const fmt = (n: number) => String(Math.round(n * 1000) / 1000)

function tokens(d: string): Array<{ cmd: string; args: number[] }> {
  const out: Array<{ cmd: string; args: number[] }> = []
  const re = /([MmLlHhVvAaCcSsZz])([^MmLlHhVvAaCcSsZz]*)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(d))) {
    const cmd = m[1]
    const nums = (m[2].match(/-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?/g) ?? []).map(Number)
    const n = ARGS[cmd.toUpperCase()]
    if (n === 0) out.push({ cmd, args: [] })
    for (let i = 0; i + n <= nums.length && n > 0; i += n) {
      // After a move, further pairs are lines.
      const c = i > 0 && cmd === 'M' ? 'L' : i > 0 && cmd === 'm' ? 'l' : cmd
      out.push({ cmd: c, args: nums.slice(i, i + n) })
    }
  }
  return out
}

/** The path `d` (24 grid) as a path in CSS pixels for an icon `size` wide, snapped for `stroke`. */
export function fitPath(d: string, size: number, stroke: number, dpr: number): string {
  const k = (size / GRID) * LIVE_SCALE
  const at = (u: number) => snap((u - GRID / 2) * k + size / 2, size, stroke, dpr)
  let x = 0, y = 0, sx = 0, sy = 0 // current point and subpath start, in grid units
  let out = ''
  for (const { cmd, args } of tokens(d)) {
    const up = cmd.toUpperCase()
    const rel = cmd !== up
    const ox = rel ? x : 0
    const oy = rel ? y : 0
    if (up === 'Z') {
      out += 'Z'
      x = sx
      y = sy
      continue
    }
    let nx = x, ny = y
    if (up === 'H') nx = args[0] + ox
    else if (up === 'V') ny = args[0] + oy
    else {
      nx = args[args.length - 2] + ox
      ny = args[args.length - 1] + oy
    }
    const px = at(x), py = at(y), qx = at(nx), qy = at(ny)
    if (up === 'M') {
      out += `M${fmt(qx)} ${fmt(qy)}`
      sx = nx
      sy = ny
    } else if (up === 'L' || up === 'H' || up === 'V') {
      // A dot is a line with no length: keep a hair of it so the round cap is drawn.
      const dot = Math.abs(nx - x) + Math.abs(ny - y) < 0.05
      out += dot ? 'h.01' : `L${fmt(qx)} ${fmt(qy)}`
    } else if (up === 'A') {
      // Keep the arc's shape: scale the radii by how much snapping stretched its chord.
      const src = Math.hypot(nx - x, ny - y) * k
      const got = Math.hypot(qx - px, qy - py)
      const f = src > 0 ? got / src : 1
      out += `A${fmt(args[0] * k * f)} ${fmt(args[1] * k * f)} ${args[2]} ${args[3]} ${args[4]} ${fmt(qx)} ${fmt(qy)}`
    } else {
      // Curves: control points follow the end they belong to, so tangents hold.
      const ctrl = (i: number, ux: number, uy: number, vx: number, vy: number) =>
        `${fmt(vx + (args[i] + ox - ux) * k)} ${fmt(vy + (args[i + 1] + oy - uy) * k)}`
      if (up === 'C') out += `C${ctrl(0, x, y, px, py)} ${ctrl(2, nx, ny, qx, qy)} ${fmt(qx)} ${fmt(qy)}`
      else out += `S${ctrl(0, nx, ny, qx, qy)} ${fmt(qx)} ${fmt(qy)}`
    }
    x = nx
    y = ny
  }
  return out
}

/** A path split at each move, so every stroke of an icon can be animated on its own. */
export function subpaths(d: string): string[] {
  return d.split(/(?=M)/).filter(Boolean)
}

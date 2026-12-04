/**
 * Which Apple device a simulator image comes from, and the geometry of the
 * frame Scop draws around it. The frame is Scop's own (drawn in CSS from these
 * numbers), not Apple's product bezels, which aren't ours to ship in an app.
 *
 * Sizes are portrait points; radii are the display's corner radius in points.
 */

export type DeviceFamily = 'iphone' | 'ipad'
/** What sits in the top of the screen: the Dynamic Island, the notch, or a home button below a square screen. */
export type DeviceCutout = 'island' | 'notch' | 'home' | 'none'

export interface DeviceProfile {
  name: string
  family: DeviceFamily
  width: number
  height: number
  /** Screenshot pixel sizes, portrait, when they aren't simply points × scale. */
  pixels: [number, number][]
  radius: number
  cutout: DeviceCutout
}

const iphone = (name: string, width: number, height: number, scale: number, radius: number, cutout: DeviceCutout, pixels?: [number, number]): DeviceProfile => ({
  name,
  family: 'iphone',
  width,
  height,
  pixels: [pixels ?? [width * scale, height * scale]],
  radius,
  cutout,
})
const ipad = (name: string, width: number, height: number, radius: number, cutout: DeviceCutout = 'none'): DeviceProfile => ({
  name,
  family: 'ipad',
  width,
  height,
  pixels: [[width * 2, height * 2]],
  radius,
  cutout,
})

export const DEVICES: DeviceProfile[] = [
  iphone('iPhone 17 Pro', 402, 874, 3, 62, 'island'),
  iphone('iPhone 17 Pro Max', 440, 956, 3, 62, 'island'),
  iphone('iPhone Air', 420, 912, 3, 62, 'island'),
  iphone('iPhone 16', 393, 852, 3, 55, 'island'),
  iphone('iPhone 16 Plus', 430, 932, 3, 55, 'island'),
  iphone('iPhone 14', 390, 844, 3, 47.33, 'notch'),
  iphone('iPhone 14 Plus', 428, 926, 3, 53.33, 'notch'),
  iphone('iPhone 13 mini', 375, 812, 3, 44, 'notch', [1080, 2340]),
  iphone('iPhone 11 Pro', 375, 812, 3, 39, 'notch'),
  iphone('iPhone 11 Pro Max', 414, 896, 3, 39, 'notch'),
  iphone('iPhone 11', 414, 896, 2, 41.5, 'notch'),
  iphone('iPhone SE', 375, 667, 2, 0, 'home'),
  ipad('iPad Pro 13-inch (M4)', 1032, 1376, 18),
  ipad('iPad Pro 11-inch (M4)', 834, 1210, 18),
  ipad('iPad Pro 12.9-inch', 1024, 1366, 18),
  ipad('iPad Pro 11-inch', 834, 1194, 18),
  ipad('iPad Air 11-inch', 820, 1180, 18),
  ipad('iPad mini', 744, 1133, 21.5),
]

export interface DeviceMatch {
  device: DeviceProfile
  landscape: boolean
}

const near = (a: number, b: number, tolerance: number) => Math.abs(a - b) <= tolerance

/**
 * The device whose screenshot is exactly `width` × `height` pixels, in either
 * orientation. `points` matches point sizes instead (the live Stage reports
 * points). `loose` falls back to the nearest aspect ratio, for images known to
 * come from the simulator that were cropped or resized.
 */
export function matchDevice(width: number, height: number, { points = false, loose = false } = {}): DeviceMatch | undefined {
  if (!(width > 0 && height > 0)) return undefined
  const landscape = width > height
  const [short, long] = landscape ? [height, width] : [width, height]
  for (const device of DEVICES) {
    const sizes: [number, number][] = points ? [[device.width, device.height]] : device.pixels
    if (sizes.some(([w, h]) => near(short, w, 2) && near(long, h, 2))) return { device, landscape }
  }
  if (!loose) return undefined
  const aspect = long / short
  let best: { device: DeviceProfile; off: number } | undefined
  for (const device of DEVICES) {
    const off = Math.abs(device.height / device.width - aspect) / aspect
    if (off < 0.015 && (!best || off < best.off)) best = { device, off }
  }
  return best && { device: best.device, landscape }
}

/** Fractions of the screen's short side. */
function bezels(device: DeviceProfile) {
  if (device.family === 'ipad') return { side: 0.045, chin: 0.045, edge: 0.009, body: device.radius / device.width + 0.045 }
  if (device.cutout === 'home') return { side: 0.075, chin: 0.29, edge: 0.014, body: 0.17 }
  return { side: 0.05, chin: 0.05, edge: 0.013, body: device.radius / device.width + 0.05 }
}

export interface DeviceGeometry {
  /** The whole device, in the same units as the screen it was asked for. */
  outer: { width: number; height: number }
  /** Where the screen sits inside it. */
  screen: { left: number; top: number; width: number; height: number; radius: number }
  /** CSS custom properties for DeviceFrame, as percentages of the device's width (cqw). */
  vars: Record<string, string>
}

/** The frame around a screen of `width` × `height` (any unit; the orientation is the match's). */
export function deviceGeometry({ device, landscape }: DeviceMatch, width: number, height: number): DeviceGeometry {
  const short = Math.min(width, height)
  const b = bezels(device)
  const side = b.side * short
  const chin = b.chin * short
  const padX = landscape ? chin : side
  const padY = landscape ? side : chin
  const outer = { width: width + padX * 2, height: height + padY * 2 }
  const radius = (device.radius / device.width) * short
  const cq = (value: number) => `${((value / outer.width) * 100).toFixed(4)}cqw`

  const vars: Record<string, string> = {
    '--device-ratio': `${outer.width} / ${outer.height}`,
    '--device-pad-x': cq(padX),
    '--device-pad-y': cq(padY),
    '--device-radius': cq(radius),
    '--device-body-radius': cq(b.body * short),
    '--device-edge': cq(b.edge * short),
  }
  if (device.cutout === 'island') {
    // The Dynamic Island: 126 × 37pt, 11pt from the top on a 393pt-wide screen.
    Object.assign(vars, { '--device-cut-long': cq(0.32 * short), '--device-cut-short': cq(0.094 * short), '--device-cut-inset': cq(0.028 * short) })
  } else if (device.cutout === 'notch') {
    Object.assign(vars, { '--device-cut-long': cq(0.56 * short), '--device-cut-short': cq(0.082 * short), '--device-cut-inset': '0cqw' })
  } else if (device.cutout === 'home') {
    Object.assign(vars, { '--device-cut-long': cq(0.18 * short), '--device-cut-inset': cq((chin - 0.18 * short) / 2) })
  }
  return { outer, screen: { left: padX, top: padY, width, height, radius }, vars }
}

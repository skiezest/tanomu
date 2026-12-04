/**
 * The window's traffic lights changed size with macOS 26: about 14pt across and 23pt apart, up from 12pt and 20pt.
 * The top bar leaves room for whichever the Mac draws, so the gap after them matches the gaps between its controls.
 * Takes the version as `process.getSystemVersion()` gives it ("26.0.0", "15.6.1"); anything unreadable counts as current.
 */
export function smallTrafficLights(systemVersion: string): boolean {
  const major = Number.parseInt(systemVersion, 10)
  return Number.isFinite(major) && major > 0 && major < 26
}

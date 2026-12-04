/**
 * The video player's arithmetic, kept free of the DOM so it can be tested:
 * the time readout, where a seek lands, which clips loop on their own, and the
 * URL that makes Chromium paint a poster frame before anything plays.
 */

/** Clips this short (a screen recording of one flow) loop until you turn it off. */
export const LOOP_UNDER_SECONDS = 30

/** How far ←/→ move. */
export const SEEK_STEP_SECONDS = 5

/** How long the pointer rests on a playing video before its controls step aside. */
export const CHROME_IDLE_MS = 2000

/** How far ↑/↓ move the volume on its slider. */
export const VOLUME_STEP = 0.1

/** "0:07", "1:04", "1:02:09": as QuickTime reads it, minutes unpadded. */
export function formatTime(seconds: number): string {
  const total = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  const ss = String(s).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`
}

/** The same for VoiceOver: "1 minute 4 seconds". */
export function spokenTime(seconds: number): string {
  const total = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  const part = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`
  const parts = [h && part(h, 'hour'), m && part(m, 'minute'), (s || (!h && !m)) && part(s, 'second')].filter(Boolean)
  return parts.join(' ')
}

/** Where a seek by `delta` seconds lands, kept inside the clip. */
export function seekTarget(current: number, delta: number, duration: number): number {
  const end = Number.isFinite(duration) && duration > 0 ? duration : Math.max(0, current + delta)
  return Math.min(end, Math.max(0, current + delta))
}

/** The time under a point on the scrubber, `x` from the track's left edge. */
export function timeAt(x: number, width: number, duration: number): number {
  if (!(width > 0) || !Number.isFinite(duration) || duration <= 0) return 0
  return Math.min(1, Math.max(0, x / width)) * duration
}

/** Whether a clip loops when it first loads. */
export const loopsByDefault = (duration: number): boolean => Number.isFinite(duration) && duration > 0 && duration <= LOOP_UNDER_SECONDS

/** A volume moved by `delta`, kept between silent and full. */
export const nudgeVolume = (volume: number, delta: number): number => Math.round(Math.min(1, Math.max(0, volume + delta)) * 100) / 100

/**
 * The source with a media fragment that starts it a moment in. With
 * preload="metadata" alone Chromium often paints nothing until play, so a
 * video showed as a black box; seeking a hair in makes it decode the first
 * frame, which serves as the poster.
 */
export function posterSource(url: string): string {
  if (!url || url.includes('#')) return url
  return `${url}#t=0.001`
}

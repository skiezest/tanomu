/**
 * Waiting for a screen to stop moving before showing it to the agent, instead
 * of a fixed sleep: after a tap or a click, frames are taken back to back until
 * two in a row look the same (a blinking caret doesn't count), or time runs out.
 * A screen that is already still costs two captures. Pure; see still.test.ts.
 */

/** How long an action's screenshot waits for the screen to settle at most. */
export const STILL_MAX_MS = 1500

/** A pixel counts as changed when a channel moved by more than this (JPEG noise stays under it). */
const CHANNEL_TOLERANCE = 24
/** Frames with fewer changed pixels than this share are the same: a caret blinking, a clock ticking. */
const STILL_SHARE = 0.002

/**
 * The share of pixels that differ between two same-sized bitmaps (4 bytes a
 * pixel, as nativeImage.toBitmap gives them). Different sizes count as all changed.
 */
export function changedShare(a: Uint8Array, b: Uint8Array): number {
  if (a.length !== b.length || a.length < 4) return 1
  let changed = 0
  for (let i = 0; i < a.length; i += 4) {
    if (
      Math.abs(a[i] - b[i]) > CHANNEL_TOLERANCE ||
      Math.abs(a[i + 1] - b[i + 1]) > CHANNEL_TOLERANCE ||
      Math.abs(a[i + 2] - b[i + 2]) > CHANNEL_TOLERANCE
    )
      changed++
  }
  return changed / (a.length / 4)
}

export const looksStill = (a: Uint8Array, b: Uint8Array) => changedShare(a, b) < STILL_SHARE

/**
 * Takes frames until two in a row look the same, or `maxMs` has passed, and
 * returns the last one. `pixels` turns a frame into a small bitmap to compare.
 * `gapMs` spaces out captures that are quicker than the screen reacts (a
 * window grab takes 20–60 ms; a remote screen answers in a few hundred).
 */
export async function waitForStill<T>(
  take: () => Promise<T>,
  pixels: (frame: T) => Uint8Array,
  {
    maxMs = STILL_MAX_MS,
    gapMs = 0,
    now = () => Date.now(),
    sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
  }: { maxMs?: number; gapMs?: number; now?: () => number; sleep?: (ms: number) => Promise<void> } = {},
): Promise<T> {
  const started = now()
  let frame = await take()
  let previous = pixels(frame)
  while (now() - started < maxMs) {
    if (gapMs) await sleep(gapMs)
    const next = await take()
    const current = pixels(next)
    frame = next
    if (looksStill(previous, current)) break
    previous = current
  }
  return frame
}

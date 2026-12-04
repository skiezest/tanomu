// The icon showcase for X: every icon that plays, on black, playing together three times with a second's hold
// between plays. Ranges are [from, to): from inclusive, to exclusive.
//
// One play lasts the glyph's bounce (--duration-slow × 1.4 = 504 ms in icons.css) plus the latest stroke's turn
// (step 4 × 60 ms in Network), 744 ms, so 45 frames at 60 fps.

export const FPS = 60;
/** Frames one play takes, its last stroke settled. */
export const PLAY = 45;
/** The still second between two plays. */
export const HOLD = FPS;
/** How many times the icons play. */
export const PLAYS = 3;
/** At rest before the first play, and after the last. X loops the video, so the two add up to the same hold. */
export const LEAD = 18;
export const TAIL = HOLD - LEAD;

/** The frame each play starts on. */
export const STARTS = Array.from({length: PLAYS}, (_, i) => LEAD + i * (PLAY + HOLD));
export const FRAMES = STARTS[PLAYS - 1] + PLAY + TAIL;

/** Which play `frame` is in and how far into it (ms), or null while the icons rest. */
export function playAt(frame: number, fps = FPS): {play: number; ms: number} | null {
  for (let play = 0; play < STARTS.length; play++) {
    const into = frame - STARTS[play];
    if (into >= 0 && into < PLAY) return {play, ms: (into / fps) * 1000};
  }
  return null;
}

/** Review stills: at rest, mid-play (strokes overshooting), settling, and the last frame. */
export const STILLS = [0, STARTS[0] + 6, STARTS[0] + 14, STARTS[1] + 24, FRAMES - 1];
export const THUMBNAIL = 0;
/** A square, 2000 px a side (Alex). */
export const SIZE = 2000;
/** The master renders at the frame's own size: vector strokes need no supersampling. */
export const MASTER_SCALE = 1;
/** X gets the master's size; 2000² at 60 fps needs H.264 level 5.1. */
export const X_SIZE = `${SIZE}:${SIZE}`;
export const X_LEVEL = '5.1';

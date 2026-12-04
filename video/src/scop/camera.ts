// The camera over a clip: keys of where it looks (cx, cy in the clip's CSS pixels) and how close (s, screen pixels per
// clip pixel), on a monotone cubic per channel (Fritsch-Carlson), so speed is continuous through every key and no
// channel overshoots (references/motion.md, "Camera"). Between keys it drifts on, never quite still.

export type Key = {f: number; cx: number; cy: number; s: number};
export type View = {cx: number; cy: number; s: number};

/** Fritsch-Carlson tangents for points (x[i], y[i]). */
function tangents(x: number[], y: number[]) {
  const n = x.length;
  const d = x.slice(0, -1).map((_, i) => (y[i + 1] - y[i]) / (x[i + 1] - x[i]));
  const m = x.map((_, i) => (i === 0 ? 0 : i === n - 1 ? 0 : d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2));
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
    const a = m[i] / d[i], b = m[i + 1] / d[i];
    const h = a * a + b * b;
    if (h > 9) { const t = 3 / Math.sqrt(h); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
  }
  return m;
}

function channel(keys: Key[], pick: (k: Key) => number, f: number) {
  const x = keys.map(k => k.f), y = keys.map(pick);
  if (f <= x[0]) return y[0];
  if (f >= x[x.length - 1]) return y[y.length - 1];
  const m = tangents(x, y);
  let i = 0;
  while (f > x[i + 1]) i++;
  const h = x[i + 1] - x[i], t = (f - x[i]) / h;
  const t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * y[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * y[i + 1] + (t3 - t2) * h * m[i + 1];
}

/** Where the camera is at frame f. */
export function viewAt(keys: Key[], f: number): View {
  return {cx: channel(keys, k => k.cx, f), cy: channel(keys, k => k.cy, f), s: channel(keys, k => k.s, f)};
}

/** The view kept inside the clip, so the window never shows past the footage's edge. */
/** `over` lets the view run that many clip pixels past the right and bottom edges, onto the app's own ground. */
export function clampView(v: View, win: {w: number; h: number}, clip: {w: number; h: number}, over = {x: 0, y: 0}): View {
  const hw = win.w / v.s / 2, hh = win.h / v.s / 2;
  const w = clip.w + over.x, h = clip.h + over.y;
  const cx = hw * 2 >= w ? w / 2 : Math.min(Math.max(v.cx, hw), w - hw);
  const cy = hh * 2 >= h ? h / 2 : Math.min(Math.max(v.cy, hh), h - hh);
  return {cx, cy, s: v.s};
}

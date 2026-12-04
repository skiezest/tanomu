// Shared geometry + SVG helpers for the Scop "cut" icon.
const rad = d => d * Math.PI / 180
const f = n => +n.toFixed(2)
// Figma-style smoothed ("continuous") rounded rect, the macOS icon shape.
function squircle(x, y, w, h, r, smoothing = 0.6) {
  const budget = Math.min(w, h) / 2
  let s = Math.min(smoothing, budget / r - 1)
  const p = Math.min((1 + s) * r, budget)
  const arcMeasure = 90 * (1 - s)
  const arc = Math.sin(rad(arcMeasure / 2)) * r * Math.SQRT2
  const alpha = (90 - arcMeasure) / 2
  const p34 = r * Math.tan(rad(alpha / 2))
  const beta = 45 * s
  const c = p34 * Math.cos(rad(beta))
  const d = c * Math.tan(rad(beta))
  const b = (p - arc - c - d) / 3
  const a = 2 * b
  const n = (...v) => v.map(f).join(' ')
  return [
    `M${n(x + w - p, y)}`,
    `c${n(a, 0, a + b, 0, a + b + c, d)}`, `a${n(r, r)} 0 0 1 ${n(arc, arc)}`, `c${n(d, c, d, b + c, d, a + b + c)}`,
    `L${n(x + w, y + h - p)}`,
    `c${n(0, a, 0, a + b, -d, a + b + c)}`, `a${n(r, r)} 0 0 1 ${n(-arc, arc)}`, `c${n(-c, d, -(b + c), d, -(a + b + c), d)}`,
    `L${n(x + p, y + h)}`,
    `c${n(-a, 0, -(a + b), 0, -(a + b + c), -d)}`, `a${n(r, r)} 0 0 1 ${n(-arc, -arc)}`, `c${n(-d, -c, -d, -(b + c), -d, -(a + b + c))}`,
    `L${n(x, y + p)}`,
    `c${n(0, -a, 0, -(a + b), d, -(a + b + c))}`, `a${n(r, r)} 0 0 1 ${n(arc, -arc)}`, `c${n(c, -d, b + c, -d, a + b + c, -d)}`,
    'Z'].join('')
}
module.exports = { squircle, f, rad }

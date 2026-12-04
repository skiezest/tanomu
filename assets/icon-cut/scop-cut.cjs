// The chosen direction: Scop's reticle as the glowing gradient rim of a dark lens, oversized and cut by the squircle.
// node scop-cut.js <out.svg> [json overrides]
const fs = require('fs')
const { squircle, f, rad } = require('./lib.cjs')
const FULL = `x="-200" y="-200" width="1424" height="1424"`
const PAL = {
  thermal: ['#6A45FF', '#D13BD0', '#FF4F74', '#FF8E2B', '#FFD84A'],
  thermalR: ['#FFD84A', '#FF8E2B', '#FF4F74', '#D13BD0', '#6A45FF'],
  lens: ['#2FE6C0', '#27B4FF', '#5B6CFF', '#A855F7', '#FF4FB0'],
  dusk: ['#3D7BFF', '#8A5BFF', '#F0479B', '#FF7A3D', '#FFC83D'],
  iris: ['#22D3EE', '#4F7CFF', '#8B5CF6', '#E84FD0', '#FF6B8B'],
  flare: ['#4C6FFF', '#B04BFF', '#FF4D8D', '#FF9040'],
}
const stops = a => a.map((s, i) => Array.isArray(s) ? `<stop offset="${s[0]}" stop-color="${s[1]}"${s[2] != null ? ` stop-opacity="${s[2]}"` : ''}/>` : `<stop offset="${f(i / (a.length - 1))}" stop-color="${s}"/>`).join('')
const lin = (id, x1, y1, x2, y2, a) => `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}">${stops(a)}</linearGradient>`
const radial = (id, cx, cy, r, a) => `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${f(cx)}" cy="${f(cy)}" r="${f(r)}">${stops(a)}</radialGradient>`
const blur = (id, sd) => `<filter id="${id}" filterUnits="userSpaceOnUse" ${FULL} color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="${sd}"/></filter>`
// Inner highlight on the lit side, inner shade on the far side, optional drop shadow: the "puffy" look.
function puff(id, { hl, sh, drop }) {
  return `<filter id="${id}" filterUnits="userSpaceOnUse" ${FULL} color-interpolation-filters="sRGB">
${drop ? `<feGaussianBlur in="SourceAlpha" stdDeviation="${drop[2]}"/><feOffset dx="${drop[0]}" dy="${drop[1]}" result="d"/><feFlood flood-color="${drop[4]}" flood-opacity="${drop[3]}"/><feComposite in2="d" operator="in" result="drop"/>` : ''}
<feOffset in="SourceAlpha" dx="${-hl[0]}" dy="${-hl[1]}"/><feComposite in="SourceAlpha" operator="out"/><feGaussianBlur stdDeviation="${hl[2]}"/><feComposite in2="SourceAlpha" operator="in" result="h"/>
<feFlood flood-color="${hl[4]}" flood-opacity="${hl[3]}"/><feComposite in2="h" operator="in" result="hl"/>
<feOffset in="SourceAlpha" dx="${-sh[0]}" dy="${-sh[1]}"/><feComposite in="SourceAlpha" operator="out"/><feGaussianBlur stdDeviation="${sh[2]}"/><feComposite in2="SourceAlpha" operator="in" result="s"/>
<feFlood flood-color="${sh[4]}" flood-opacity="${sh[3]}"/><feComposite in2="s" operator="in" result="sh"/>
<feMerge>${drop ? '<feMergeNode in="drop"/>' : ''}<feMergeNode in="SourceGraphic"/><feMergeNode in="sh"/><feMergeNode in="hl"/></feMerge>
</filter>`
}
// Reticle silhouette (ring, four capsule ticks, fillets where they meet), grown by e. Mask content.
function silhouette(c, e = 0, col = '#fff') {
  const { cx, cy, R, W, T, tIn, tOut, fillet } = c
  const h = T / 2 + e, Ro = R + W / 2 + e, Ri = R - W / 2 - e, q = fillet - e
  let s = `<circle cx="${cx}" cy="${cy}" r="${R}" fill="none" stroke="${col}" stroke-width="${f(W + 2 * e)}"/>`
  for (let i = 0; i < 4; i++) {
    const a = rad(i * 90), ca = Math.cos(a), sa = Math.sin(a)
    const P = (u, v) => [cx + u * ca - v * sa, cy + u * sa + v * ca]
    const pt = p => `${f(p[0])} ${f(p[1])}`
    const A = P(tIn, 0), B = P(tOut, 0)
    s += `<line x1="${f(A[0])}" y1="${f(A[1])}" x2="${f(B[0])}" y2="${f(B[1])}" stroke="${col}" stroke-width="${f(2 * h)}" stroke-linecap="round"/>`
    if (q <= 0.5) continue
    for (const sd of [1, -1]) for (const outer of [true, false]) {
      const Rc = outer ? Ro : Ri, d = outer ? Rc + q : Rc - q, push = outer ? -12 : 12
      const uc = Math.sqrt(d * d - (h + q) * (h + q))
      const P1 = P(uc, sd * h), P1in = P(uc, sd * (h - 12))
      const P2 = P(Math.sqrt(Rc * Rc - h * h) * (Rc + push) / Rc, sd * (h - 12))
      const P3 = P(uc * Rc / d, sd * (h + q) * Rc / d), P3p = P(uc * (Rc + push) / d, sd * (h + q) * (Rc + push) / d)
      const Cs = P(uc, sd * (h + q))
      const cross = (P3[0] - Cs[0]) * (P1[1] - Cs[1]) - (P3[1] - Cs[1]) * (P1[0] - Cs[0])
      s += `<path d="M${pt(P1)}L${pt(P1in)}L${pt(P2)}L${pt(P3p)}L${pt(P3)}A${f(q)} ${f(q)} 0 0 ${cross > 0 ? 1 : 0} ${pt(P1)}Z" fill="${col}"/>`
    }
  }
  return s
}
const DEFAULTS = {
  inset: 0, corner: 0.2237,
  cx: 712, cy: 712, R: 470, W: 84, T: 76, tIn: 252, tOut: 598, fillet: 34,
  palette: 'thermal', grad: [110, 1040, 1010, 150], dot: 60,
  glow: 0.3, tightGlow: 0.3, spec: 0.5, lensGlint: 0.14,
}
function build(o = {}) {
  const c = { ...DEFAULTS, ...o }
  const S = 1024, w = S - 2 * c.inset, r = c.corner * w
  const Ri = c.R - c.W / 2
  const rect = (fill, mask) => `<rect ${FULL} fill="${fill}"${mask ? ` mask="url(#${mask})"` : ''}/>`
  const ret = rect('url(#rim)', 'reticle')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">
<title>Scop</title>
<defs>
<clipPath id="squircle"><path d="${squircle(c.inset, c.inset, w, w, r)}"/></clipPath>
${lin('bg', 0, c.inset, 0, S - c.inset, ['#202024', '#121214'])}
${radial('bgLight', 240, 110, 780, [[0, '#fff', .07], [1, '#fff', 0]])}
${lin('edge', 0, c.inset, 0, S - c.inset, [[0, '#fff', .28], [.3, '#fff', .06], [1, '#fff', .03]])}
${lin('rim', ...c.grad, PAL[c.palette])}
${radial('lens', c.cx - c.R * .55, c.cy - c.R * .6, c.R * 1.75, [[0, '#33333c'], [.45, '#1e1e23'], [1, '#111113']])}
${lin('white', c.cx - c.dot, c.cy - c.dot, c.cx + c.dot, c.cy + c.dot, ['#ffffff', '#dcdfe9'])}
${lin('glint', c.cx - c.R * .75, c.cy - c.R * .75, c.cx - c.R * .15, c.cy - c.R * .15, [[0, '#fff', 1], [1, '#fff', 0]])}
<mask id="reticle" maskUnits="userSpaceOnUse" ${FULL}>${silhouette(c, 0)}</mask>
<mask id="specular" maskUnits="userSpaceOnUse" ${FULL}>${silhouette(c, -c.W * .2)}<g transform="translate(7 9)">${silhouette(c, -c.W * .2, '#000')}</g></mask>
<clipPath id="lensClip"><circle cx="${c.cx}" cy="${c.cy}" r="${Ri + 2}"/></clipPath>
${blur('b48', 48)}${blur('b20', 20)}${blur('b14', 14)}${blur('b10', 10)}${blur('b3', 3)}${blur('b2', 1.6)}
${puff('tube', { hl: [-7, -9, 6, 0.55, '#fff'], sh: [8, 10, 9, 0.4, '#2a0030'] })}
${puff('button', { hl: [-5, -6, 5, 1, '#fff'], sh: [10, 13, 12, 0.6, '#676c8a'], drop: [8, 14, 15, 0.62, '#000'] })}
</defs>
<g clip-path="url(#squircle)">
<rect width="1024" height="1024" fill="url(#bg)"/>
<rect width="1024" height="1024" fill="url(#bgLight)"/>
<g filter="url(#b48)" opacity="${c.glow}">${ret}</g>
<g filter="url(#b14)" opacity="${c.tightGlow}">${ret}</g>
<circle cx="${c.cx}" cy="${c.cy}" r="${Ri + 2}" fill="url(#lens)"/>
<g clip-path="url(#lensClip)">
<g filter="url(#b20)" opacity=".72" transform="translate(12 18)">${rect('#000', 'reticle')}</g>
${c.lensGlint ? `<g filter="url(#b10)" opacity="${c.lensGlint}"><circle cx="${c.cx}" cy="${c.cy}" r="${Ri - 60}" fill="none" stroke="url(#glint)" stroke-width="38"/></g>` : ''}
<g filter="url(#b2)" opacity=".4"><circle cx="${c.cx}" cy="${c.cy}" r="${Ri - 2}" fill="none" stroke="#8a8a98" stroke-width="5"/></g>
</g>
<g filter="url(#tube)">${ret}</g>
<g filter="url(#b3)" opacity="${c.spec}">${rect('#fff', 'specular')}</g>
${c.dot ? `<g filter="url(#button)"><circle cx="${c.cx}" cy="${c.cy}" r="${c.dot}" fill="url(#white)"/></g>` : ''}
</g>
<path d="${squircle(c.inset + 2, c.inset + 2, w - 4, w - 4, r - 2)}" fill="none" stroke="url(#edge)" stroke-width="4"/>
</svg>
`
  // prefix ids so the SVG can be inlined in a page without clashing with the page's own ids
  return svg.replace(/id="([^"]+)"/g, 'id="scop-$1"').replace(/url\(#([^)]+)\)/g, 'url(#scop-$1)').replace(/\n\s*\n/g, '\n')
}
if (require.main === module) {
  const [out, json] = process.argv.slice(2)
  fs.writeFileSync(out, build(json ? JSON.parse(json) : {}))
}
module.exports = { build, PAL, DEFAULTS }

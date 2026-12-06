// Peeking columns, the Aqua cut: its motion and its script.
//
// The same Mail window as the columns cut, its four columns now islands on the window's chrome: mailboxes, list,
// message, details, GAP apart, INSET in from the window's edge. The window is SHIFT px too narrow for all four, so the
// two at the ends take turns: PEEK px of the one that doesn't fit shows at the window's inside edge, clipped by the
// padding and faded out toward it by a gradient mask, enough to see its header's icon and the start of what's in it.
// It's veiled (dimmed and a little desaturated) like a closed drawer: you reveal it, you don't click what's in it.
//
// Point at it and the pointer becomes the pointing hand, the whole row of islands slides LEAN px toward it, gaps and
// all, so more of it shows while the island at the far end goes partly under the padding and the mask there, the veil
// thins, and a small glass button with an arrow fades in on the island, where the pointer will be. Nothing lifts or
// covers a neighbour. Click and the
// same spring carries the row on through the full slide, with a little overshoot, and the veil lifts: the island is
// in, and live, and the one at the far end becomes the veiled peek on that side. The lean has no overshoot;
// everything is a spring. In the title bar, a bar for each column, filled as far as the column shows, follows it all.
//
// A scripted cursor plays it in a loop of LOOP seconds that ends exactly where it began. Hover is worked out from
// where the cursor is, as a real pointer would be, so the script only moves and clicks.
//
// Time comes from performance.now and requestAnimationFrame, so record.mjs can drive it on its virtual clock (one
// frame per step). Springs are integrated in fixed 1/240 s steps, so a frame looks the same however it's reached.
// ?t=3.2 shows that moment and stops, for checking a layout.

const LEFT = 50 // the window on the screen (and in aqua.css)
const TOP = 130
const W = 980
const H = 820
const BAR = 44 // the title bar, which stays put
const INSET = 8 // the window's padding round the islands
const ISLANDS_TOP = BAR + 6
const CW = W - 2 * INSET // the width the islands share: the window less its padding
const SIDE = 220 // the mailboxes island
const DETAILS = 220 // the details island: as wide as the mailboxes, so each end peeks in by the same amount
const PEEK = 60 // how much of the island that doesn't fit shows at rest
const SHIFT = DETAILS - PEEK // how far the strip slides when the islands take turns
const DETAILS_AT = CW - PEEK // where the details island starts in the strip
const LEAN = 100 // how far the row slides toward a peek under the pointer: 160px of it in all
const FADE_REST = 36 // the mask's ramp at the window's inside edge
const FADE_HOVER = 26 // and once an island is out: it shows more, and more solid
const ZONE_SLACK = 12 // a peek answers the pointer a little before its visible edge
const VEIL_HOVER = 0.72 // how much of the veil stays while a peek is pointed at
const PILL_ABOVE = 46 // the pill's centre above where the pointer rests on a peek, so the hand doesn't cover it

const LOOP = 10 // s
const REST = { x: 700, y: 872 }
const SCRIPT = [
  [0.6, 'move', 'right'],
  [2.45, 'down'],
  [2.54, 'up'],
  [3.15, 'move', 'add'],
  [4.12, 'down'],
  [4.2, 'up'],
  [5.35, 'move', 'left'],
  [6.95, 'down'],
  [7.04, 'up'],
  [7.6, 'move', 'rest'],
  [8.9, 'reset'],
]

const SUB = 1 / 240

// SF Symbols, as SF Pro (the font from developer.apple.com/fonts, in /Library/Fonts) carries them: private-use glyphs
// that set with the text, at its weight. sf-codepoints.swift finds a symbol's code point by drawing it with AppKit and
// matching it among the font's glyphs.
const SF = {
  tray: 0x100223,
  star: 0x1002c2,
  flag: 0x1002c9,
  doc: 0x100237,
  paperplane: 0x10021f,
  archivebox: 0x10022d,
  trash: 0x100211,
  folder: 0x100215,
  magnifyingglass: 0x1002ab,
  'line.3.horizontal.decrease.circle': 0x100308,
  'arrowshape.turn.up.left': 0x10024c,
  'arrowshape.turn.up.right': 0x100250,
  'square.and.pencil': 0x10020e,
  envelope: 0x100355,
  video: 0x100349,
  calendar: 0x100249,
  clock: 0x10042b,
  mappin: 0x1003aa,
  checkmark: 0x100185,
  'chevron.left': 0x100189,
  'chevron.right': 0x10018a,
}
for (const el of document.querySelectorAll('[data-sf]')) el.textContent = String.fromCodePoint(SF[el.dataset.sf])

// A symbol set as text sits on its glyph's advance and the line, not on its ink, and the ink isn't centred in either
// (the reply arrow's head pulls it left, the trash can sits high). So each one is moved until its ink is centred in its
// own box, which its button or row centres: every icon then sits in the middle of what holds it.
function centreSymbols() {
  const ctx = document.createElement('canvas').getContext('2d')
  for (const el of document.querySelectorAll('.sf')) {
    const cs = getComputedStyle(el)
    ctx.font = `${cs.fontWeight} ${cs.fontSize} 'SF Pro'`
    const m = ctx.measureText(el.textContent)
    const w = el.offsetWidth
    const h = el.offsetHeight
    // The text's start (it's centred in a box wider than its advance) and baseline (its content area is centred in
    // the line, so the baseline is the ascent below where that starts).
    const x0 = (w - m.width) / 2
    const base = (h - (m.fontBoundingBoxAscent + m.fontBoundingBoxDescent)) / 2 + m.fontBoundingBoxAscent
    const inkX = x0 + (m.actualBoundingBoxRight - m.actualBoundingBoxLeft) / 2
    const inkY = base - (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2
    el.style.transform = `translate(${(w / 2 - inkX).toFixed(2)}px, ${(h / 2 - inkY).toFixed(2)}px)`
  }
}

class Spring {
  constructor(x, omega = 12, zeta = 1) {
    this.x = x
    this.v = 0
    this.to = x
    this.omega = omega
    this.zeta = zeta
  }
  set(to, omega, zeta) {
    this.to = to
    if (omega !== undefined) this.omega = omega
    if (zeta !== undefined) this.zeta = zeta
  }
  jump(x) {
    this.x = this.to = x
    this.v = 0
  }
  step(dt) {
    const a = this.omega * this.omega * (this.to - this.x) - 2 * this.zeta * this.omega * this.v
    this.v += a * dt
    this.x += this.v * dt
  }
}

const $ = (s, root = document) => root.querySelector(s)
const cols = $('.cols')
const track = $('.track')
const label = $('.label')
const side = $('.side')
const details = $('.details')
const veilL = $('.side .veil')
const veilR = $('.details .veil')
const cursorEl = $('.cursor')
const arrow = $('.cursor__arrow')
const hand = $('.cursor__hand')
const ripple = $('.ripple')
const add = $('.add')
const addA = $('.add__a')
const addB = $('.add__b')
const colmap = [...document.querySelectorAll('.colmap b')]

// The islands' x on the screen is LEFT + INSET + their x in the strip.
const X0 = LEFT + INSET
let ADD = { x: 0, y: 0 }
const PLACES = {
  rest: REST,
  right: { x: X0 + CW - 30, y: 556 }, // over the middle of the peek
  left: { x: X0 + 30, y: 556 },
  add: ADD,
}

// State
let turn = 0 // 0: mailboxes in, details peeking at the right; 1: details in, mailboxes peeking at the left
let hover = null // 'left' | 'right' | null
let armed = true // off after a switch until the pointer leaves the edge it's on
let onPeek = false // the pointer is over a peek: the pointing hand
let mark = 'rest'
let pressed = false
let added = false

const stripX = new Spring(0, 10, 0.8) // the row: leans on hover (ω 13, ζ 1), slides on a click (ω 10, ζ 0.8)
const hovL = new Spring(0, 13, 1) // how far into a hover each side is, for its mask
const hovR = new Spring(0, 13, 1)
const veilSide = new Spring(0, 12, 1) // the veils: 1 on a peek, VEIL_HOVER while it's pointed at, 0 once it's in
const veilDetails = new Spring(1, 12, 1)
const vis = new Spring(0, 18)
// The cursor: a lead spring and one following it, so a move eases out of rest and into its target.
const lead = { x: new Spring(REST.x, 8.5), y: new Spring(REST.y, 8.5) }
const pos = { x: new Spring(REST.x, 9), y: new Spring(REST.y, 9) }
const press = new Spring(0, 42, 0.75)
const rip = new Spring(1, 7.5)
let ripAt = { x: 0, y: 0 }
const addS = new Spring(0, 18, 0.9)
let labelSide = 'right'

// Where each end island's visible inner edge is, in the strip's frame (0 at the window's inside left edge).
const detailsEdge = () => DETAILS_AT + stripX.x
const sideEdge = () => SIDE + stripX.x

// Which peek the pointer is on, if one waits there.
function edgeUnder(x, y) {
  if (y < TOP + ISLANDS_TOP || y > TOP + H - INSET || x < LEFT || x > LEFT + W) return null
  const cx = x - X0
  if (turn === 0) {
    if (cx >= Math.min(detailsEdge(), CW - PEEK) - ZONE_SLACK) return 'right'
  } else if (cx <= Math.max(sideEdge(), PEEK) + ZONE_SLACK) return 'left'
  return null
}

function setHover(next) {
  if (next === hover) return
  hover = next
  stripX.set(-turn * SHIFT + (hover === 'right' ? -LEAN : hover === 'left' ? LEAN : 0), 13, 1)
  hovR.set(hover === 'right' ? 1 : 0)
  hovL.set(hover === 'left' ? 1 : 0)
  if (turn === 0) veilDetails.set(hover === 'right' ? VEIL_HOVER : 1, 12, 1)
  else veilSide.set(hover === 'left' ? VEIL_HOVER : 1, 12, 1)
  if (hover) {
    labelSide = hover
    vis.set(1, 18, 1)
    mark = `hover-${hover}`
  } else vis.set(0, 24, 1)
}

function switchTo(next) {
  turn = next === 'right' ? 1 : 0
  armed = false
  hover = null
  hovR.set(0)
  hovL.set(0)
  vis.set(0, 26, 1)
  stripX.set(-turn * SHIFT, 10, 0.8)
  // The island coming in lifts its veil as it arrives; the one going out to the far edge veils as it goes.
  veilDetails.set(turn === 1 ? 0 : 1, turn === 1 ? 9 : 7, 1)
  veilSide.set(turn === 0 ? 0 : 1, turn === 0 ? 9 : 7, 1)
  mark = `switch-${next}`
}

function run([, what, where]) {
  const p = { x: pos.x.x, y: pos.y.x }
  if (what === 'move') {
    lead.x.set(PLACES[where].x)
    lead.y.set(PLACES[where].y)
    mark = where
  } else if (what === 'down') {
    pressed = true
    press.set(1)
    ripAt = p
    rip.jump(0)
    rip.set(1)
  } else if (what === 'up') {
    pressed = false
    press.set(0)
    if (hover && armed) switchTo(hover)
    else if (turn === 1 && Math.abs(p.x - ADD.x) < 36 && Math.abs(p.y - ADD.y) < 14) {
      added = true
      addS.set(1)
      mark = 'select'
    }
  } else if (what === 'reset') {
    // The details island is back to a peek by now and the button is well out of it: put it back as it was,
    // unseen, so the loop ends where it began.
    added = false
    addS.jump(0)
    mark = 'home'
  }
}

let simT = 0 // s since the start
let nextEvent = 0
let loopN = 0

function tick() {
  simT += SUB
  const n = Math.floor(simT / LOOP + 1e-9)
  if (n !== loopN) {
    loopN = n
    nextEvent = 0
    mark = 'rest'
  }
  const local = simT - n * LOOP
  while (nextEvent < SCRIPT.length && SCRIPT[nextEvent][0] <= local + 1e-9) run(SCRIPT[nextEvent++])

  lead.x.step(SUB)
  lead.y.step(SUB)
  pos.x.set(lead.x.x)
  pos.y.set(lead.y.x)
  pos.x.step(SUB)
  pos.y.step(SUB)

  const edge = edgeUnder(pos.x.x, pos.y.x)
  onPeek = edge !== null
  if (!armed && !edge) armed = true
  if (armed) setHover(edge)

  for (const s of [stripX, hovL, hovR, veilSide, veilDetails, vis, press, rip, addS]) s.step(SUB)
}

const mix = (a, b, k) => a + (b - a) * k
const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v))
const smooth = (v) => v * v * (3 - 2 * v)

function render() {
  const off = stripX.x
  track.style.transform = `translate3d(${off.toFixed(2)}px, 0, 0)`

  // The mask, at each inside edge where an island is cut off (the peek's, and the far one's while the row leans):
  // transparent at the edge, solid FADE px in, eased so the cut island's near part still reads. An edge whose island
  // is fully in has none.
  const cutL = smooth(clamp(-off / PEEK))
  const cutR = smooth(clamp((off + SHIFT) / PEEK))
  const fl = mix(FADE_REST, FADE_HOVER, clamp(hovL.x)) * cutL
  const fr = mix(FADE_REST, FADE_HOVER, clamp(hovR.x)) * cutR
  const stops = (f, at, dir) => (f < 0.05 ? `#000 ${at}px` : `transparent ${at}px, rgb(0 0 0 / 0.6) ${(at + dir * f * 0.45).toFixed(2)}px, #000 ${(at + dir * f).toFixed(2)}px`)
  const mask = `linear-gradient(to right, ${stops(fl, 0, 1)}, ${stops(fr, CW, -1).split(', ').reverse().join(', ')})`
  cols.style.maskImage = mask
  cols.style.webkitMaskImage = mask

  // The veils: a soft wash over the island, and its colour taken down a little under it.
  for (const [el, veil, k] of [[side, veilL, veilSide.x], [details, veilR, veilDetails.x]]) {
    const a = clamp(k)
    veil.style.opacity = a.toFixed(3)
    el.style.filter = `saturate(${(1 - 0.5 * a).toFixed(3)})` // always set, so the island renders the same way at rest
  }

  // The pill: on the peeking island, centred over the part of it that shows clear of the mask, at a set height a
  // little above where the pointer rests on a peek. It only fades in (with a touch of scale); it doesn't travel.
  const v = clamp(vis.x)
  const lw = label.offsetWidth
  const lh = label.offsetHeight
  const right = labelSide === 'right'
  const shownFrom = right ? detailsEdge() : 0
  const shownTo = right ? CW : sideEdge()
  const fade = right ? fr : fl
  const mid = right ? (shownFrom + shownTo - fade) / 2 : (shownFrom + fade + shownTo) / 2
  const lx = X0 + mid - lw / 2
  const ly = PLACES[labelSide].y - PILL_ABOVE - lh / 2
  label.style.opacity = (v * v).toFixed(3)
  label.style.transform = `translate3d(${lx.toFixed(2)}px, ${ly.toFixed(2)}px, 0) scale(${(0.96 + 0.04 * v).toFixed(4)})`
  $('.label__back', label).style.display = right ? 'none' : ''
  $('.label__go', label).style.display = right ? '' : 'none'

  // The column map: each column's bar filled over the part of it that's inside the window.
  for (let i = 0; i < colmap.length; i++) {
    const [at, w] = ISLANDS[i]
    const from = clamp((-off - at) / w)
    const to = clamp((-off + CW - at) / w)
    colmap[i].style.clipPath = `inset(0 ${((1 - to) * 100).toFixed(2)}% 0 ${(from * 100).toFixed(2)}% round 3px)`
  }

  // The cursor: the arrow, or the pointing hand over a peek, as macOS swaps them.
  const cx = pos.x.x
  cursorEl.style.transform = `translate3d(${cx.toFixed(2)}px, ${pos.y.x.toFixed(2)}px, 0)`
  arrow.style.display = onPeek ? 'none' : 'block'
  hand.style.display = onPeek ? 'block' : 'none'
  const sq = `scale(${(1 - 0.12 * press.x).toFixed(4)})`
  arrow.style.transform = sq
  hand.style.transform = sq

  const r = clamp(rip.x)
  ripple.style.opacity = (0.9 * (1 - r) * (1 - r)).toFixed(3)
  ripple.style.transform = `translate3d(${ripAt.x.toFixed(2)}px, ${ripAt.y.toFixed(2)}px, 0) scale(${(0.35 + 0.75 * r).toFixed(4)})`

  // Add → Added: the faces cross over, and the new one settles in from a touch smaller.
  const a = addS.x
  addA.style.opacity = clamp(1 - a * 1.6).toFixed(3)
  addB.style.opacity = clamp(a * 1.3 - 0.1).toFixed(3)
  addB.style.transform = `scale(${(0.9 + 0.1 * a).toFixed(4)})`

  document.body.dataset.mark = mark
  window.__peek = {
    t: simT,
    loop: LOOP,
    mark,
    hover,
    cur: turn,
    cursor: [pos.x.x, pos.y.x],
    pressed,
    strip: off,
    lean: [hovL.x, hovR.x],
    hand: onPeek,
    event: [ADD.x, ADD.y],
    selected: added,
    // For compose.py: where the edges the camera leans into are, and the edge shots' top and zoom (high enough to keep
    // the title bar the islands sit under).
    edges: [LEFT, LEFT + W],
    mid: null, // the slides stay inside the edge shots, so the camera holds still through them
    edgeShot: [TOP - 24, 1.45],
  }
}

let ISLANDS = [] // each island's x in the strip and its width, for the column map

function start() {
  centreSymbols()
  ISLANDS = [...track.children].map((el) => [el.offsetLeft, el.offsetWidth])
  // Where the Add button is once the details island is in: measured now, with the strip at 0, then moved over.
  const r = add.getBoundingClientRect()
  ADD.x = r.left + r.width / 2 - SHIFT
  ADD.y = r.top + r.height / 2 + 1

  const frozen = new URLSearchParams(location.search).get('t')
  if (frozen !== null) {
    const until = Number(frozen)
    while (simT < until - 1e-9) tick()
    render()
  } else {
    let last = performance.now()
    const frame = (now) => {
      const steps = Math.min(240, Math.round((now - last) / (1000 * SUB)))
      last += steps * 1000 * SUB
      for (let i = 0; i < steps; i++) tick()
      render()
      requestAnimationFrame(frame)
    }
    render()
    requestAnimationFrame(frame)
  }
}

// SF Pro is a local font, there as soon as the page is: without it the symbols are blank, so say so rather than record.
const probe = document.createElement('canvas').getContext('2d')
probe.font = "40px 'SF Pro', monospace"
const withSF = probe.measureText(String.fromCodePoint(SF.tray)).width
probe.font = '40px monospace'
if (Math.abs(withSF - probe.measureText(String.fromCodePoint(SF.tray)).width) < 0.5)
  throw new Error('SF Pro is not installed (developer.apple.com/fonts): it carries the SF Symbols this scene draws')
document.fonts.ready.then(start)

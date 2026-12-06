// Peeking columns: the columns cut's motion and its script.
//
// One Mail window holds four columns in a strip: mailboxes, list, message, details. It's SHIFT px too narrow for
// all four, so they take turns: the three that fit fill the window edge to edge and PEEK px of the fourth shows at
// the window's inside edge, under the title bar, faded out by a gradient mask. Rest the pointer on that edge and the
// strip leans LEAN px toward it (the peek shows PEEK + LEAN px, more solid) with a label saying what's there. Click
// and the strip slides over: the peeking column comes fully in, and the one at the far edge becomes the peek on that
// side. Everything moves on springs.
//
// A scripted cursor plays it in a loop of LOOP seconds that ends exactly where it began. Hover is worked out from
// where the cursor is, as a real pointer would be, so the script only moves and clicks.
//
// Time comes from performance.now and requestAnimationFrame, so record.mjs can drive it on its virtual clock (one
// frame per step). Springs are integrated in fixed 1/240 s steps, so a frame looks the same however it's reached.
// ?t=3.2 shows that moment and stops, for checking a layout.

const LEFT = 60 // the window on the screen (and in columns.css)
const TOP = 140
const W = 960
const H = 800
const BAR = 46 // the title bar, which stays put
const SIDE = 224 // the mailboxes column
const DETAILS = 224 // the details column: as wide as the mailboxes, so each end peeks in by the same amount
const PEEK = 30 // how much of the column that doesn't fit shows at rest
const SHIFT = DETAILS - PEEK // how far the strip slides when the columns take turns
const LEAN = 70 // how much further the strip leans toward the peek under the pointer
const FADE_REST = 34 // the mask's ramp at the window's edge
const FADE_HOVER = 24 // and once a column is leaning in: it shows more, and more solid
const ZONE_SLACK = 14 // a peek answers the pointer a little before its visible edge

const LOOP = 10 // s
const REST = { x: 772, y: 846 }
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
const labelText = $('.label__text')
const cursorEl = $('.cursor')
const cursorSvg = $('.cursor svg')
const ripple = $('.ripple')
const add = $('.add')
const addA = $('.add__a')
const addB = $('.add__b')
const NAMES = { right: 'Details', left: 'Mailboxes' }

// Where the Add button sits on the screen once the details column is in (the strip at -SHIFT).
function rectIn(el, ancestor) {
  let x = 0
  let y = 0
  for (let e = el; e && e !== ancestor; e = e.offsetParent) {
    x += e.offsetLeft
    y += e.offsetTop
  }
  return { x, y, w: el.offsetWidth, h: el.offsetHeight }
}
let ADD = { x: 0, y: 0 }
const PLACES = { rest: REST, right: { x: LEFT + W - 14, y: 528 }, left: { x: LEFT + 14, y: 528 }, add: ADD }

// State
let turn = 0 // 0: mailboxes in, details peeking at the right; 1: details in, mailboxes peeking at the left
let hover = null // 'left' | 'right' | null
let armed = true // off after a switch until the pointer leaves the edge it's on
let mark = 'rest'
let pressed = false
let added = false

const stripX = new Spring(0)
const hovL = new Spring(0, 16)
const hovR = new Spring(0, 16)
const vis = new Spring(0, 18)
const labelY = new Spring(PLACES.right.y, 22)
// The cursor: a lead spring and one following it, so a move eases out of rest and into its target.
const lead = { x: new Spring(REST.x, 8.5), y: new Spring(REST.y, 8.5) }
const pos = { x: new Spring(REST.x, 9), y: new Spring(REST.y, 9) }
const press = new Spring(0, 42, 0.75)
const rip = new Spring(1, 7.5)
let ripAt = { x: 0, y: 0 }
const addS = new Spring(0, 18, 0.9)
let labelSide = 'right'

// Which inside edge the pointer is on, if a column waits there.
function edgeUnder(x, y) {
  if (y < TOP + BAR || y > TOP + H || x < LEFT - 4 || x > LEFT + W + 4) return null
  const off = stripX.x
  if (turn === 0) {
    const near = LEFT + W - PEEK + off // the details column's near edge
    if (x >= Math.min(near, LEFT + W - PEEK) - ZONE_SLACK) return 'right'
  } else {
    const near = LEFT + SIDE + off // the mailboxes' near edge
    if (x <= Math.max(near, LEFT + PEEK) + ZONE_SLACK) return 'left'
  }
  return null
}

function setHover(next) {
  if (next === hover) return
  hover = next
  stripX.set(-turn * SHIFT + (hover === 'right' ? -LEAN : hover === 'left' ? LEAN : 0), 13, 1)
  hovR.set(hover === 'right' ? 1 : 0)
  hovL.set(hover === 'left' ? 1 : 0)
  if (hover) {
    labelSide = hover
    labelText.textContent = NAMES[hover]
    vis.set(1, 18, 1)
    mark = `hover-${hover}`
  } else vis.set(0, 24, 1)
}

function switchTo(side) {
  turn = side === 'right' ? 1 : 0
  armed = false
  hover = null
  hovR.set(0)
  hovL.set(0)
  vis.set(0, 26, 1)
  stripX.set(-turn * SHIFT, 10, 0.84)
  mark = `switch-${side}`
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
    // The details column is back to a peek by now and the button is well out of it: put it back as it was,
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
  if (!armed && !edge) armed = true
  if (armed) setHover(edge)
  labelY.set(pos.y.x)

  for (const s of [stripX, hovL, hovR, vis, labelY, press, rip, addS]) s.step(SUB)
}

const mix = (a, b, k) => a + (b - a) * k
const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v))
const smooth = (v) => v * v * (3 - 2 * v)

function render() {
  const off = stripX.x
  track.style.transform = `translate3d(${off.toFixed(2)}px, 0, 0)`

  // The mask, at each inside edge where a column is cut off: transparent at the window's edge, solid FADE px in,
  // eased so the peek's near edge still reads. An edge whose column is fully in has none.
  const cutL = smooth(clamp(-off / PEEK))
  const cutR = smooth(clamp((off + SHIFT) / PEEK))
  const fl = mix(FADE_REST, FADE_HOVER, clamp(hovL.x)) * cutL
  const fr = mix(FADE_REST, FADE_HOVER, clamp(hovR.x)) * cutR
  const stops = (f, at, dir) => (f < 0.05 ? `#000 ${at}px` : `transparent ${at}px, rgb(0 0 0 / 0.6) ${(at + dir * f * 0.45).toFixed(2)}px, #000 ${(at + dir * f).toFixed(2)}px`)
  const mask = `linear-gradient(to right, ${stops(fl, 0, 1)}, ${stops(fr, W, -1).split(', ').reverse().join(', ')})`
  cols.style.maskImage = mask
  cols.style.webkitMaskImage = mask

  // The label: beside the pointer, toward the column it brings in, and slides a little that way as it comes in.
  const v = clamp(vis.x)
  const cx = pos.x.x
  const lw = label.offsetWidth
  const right = labelSide === 'right'
  const lx = right ? cx - 18 - lw : cx + 32
  const ly = labelY.x + 12 - 17
  const slide = (1 - v) * 10 * (right ? -1 : 1)
  label.style.opacity = (v * v).toFixed(3)
  label.style.transform = `translate3d(${(lx + slide).toFixed(2)}px, ${ly.toFixed(2)}px, 0) scale(${(0.92 + 0.08 * v).toFixed(4)})`
  label.style.transformOrigin = right ? '100% 50%' : '0% 50%'
  $('.label__back', label).style.display = right ? 'none' : ''
  $('.label__go', label).style.display = right ? '' : 'none'

  cursorEl.style.transform = `translate3d(${(cx - 11.25).toFixed(2)}px, ${(pos.y.x - 8.3).toFixed(2)}px, 0)`
  cursorSvg.style.transform = `scale(${(1 - 0.12 * press.x).toFixed(4)})`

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
    event: [ADD.x, ADD.y],
    selected: added,
    // For compose.py: where the edges the camera leans into are, and its shot once the columns have slid over.
    edges: [LEFT, LEFT + W],
    mid: [660, 540, 1.2],
    edgeShot: [TOP - 24, 1.45], // the edge shots' top and zoom: high enough to keep the title bar the columns sit under
  }
}

function start() {
  const r = rectIn(add, track)
  ADD.x = LEFT - SHIFT + r.x + r.w / 2
  ADD.y = TOP + BAR + r.y + r.h / 2 + 2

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

// Measure and start once Inter has loaded, so the label and the button are sized in it.
document.fonts
  .load('13px InterVariable')
  .then(() => document.fonts.ready)
  .then(start)

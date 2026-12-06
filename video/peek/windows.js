// Peeking windows: the scene's motion and its script.
//
// Four windows sit in a strip. The current one is in the middle, PEEK px of each neighbour shows at the screen's
// edge, and a gradient mask fades the neighbours out into the edge. Rest the pointer on a neighbour and the whole
// strip leans LEAN px toward it (it shows PEEK + LEAN px, more solid), with a label saying where it goes. Click and
// the strip slides on to it; the window you left becomes the peek at the other edge. Everything moves on springs.
//
// A scripted cursor plays it in a loop of LOOP seconds that ends exactly where it began. Hover is worked out from
// where the cursor is, as a real pointer would be, so the script only moves and clicks.
//
// Time comes from performance.now and requestAnimationFrame, so record.mjs can drive it on its virtual clock (one
// frame per step). Springs are integrated in fixed 1/240 s steps, so a frame looks the same however it's reached.
// ?t=3.2 shows that moment and stops, for checking a layout.

const SCREEN = 1080
const W = 880 // a window's width (and the slots' width in peek.css)
const M = 100 // the current window's distance from either edge of the screen
const PEEK = 30 // how much of a neighbour shows at rest
const GAP = M - PEEK // between windows
const STEP = W + GAP // from one window to the next
const LEAN = 70 // how much further the strip leans toward a neighbour under the pointer
const TOP = 150
const H = 780
const FADE_REST = 34 // the mask's ramp at the screen's edge
const FADE_HOVER = 24 // and once a neighbour is leaning in: it shows more, and more solid
const ZONE_SLACK = 14 // a neighbour answers the pointer a little before its visible edge

const LOOP = 10 // s
const REST = { x: 724, y: 846 }
const SCRIPT = [
  [0.6, 'move', 'right'],
  [2.45, 'down'],
  [2.54, 'up'],
  [3.15, 'move', 'event'],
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
const slots = [...document.querySelectorAll('.slot')]
const wins = slots.map((s) => $('.win', s))
const names = slots.map((s) => s.dataset.name)
const strip = $('.strip')
const label = $('.label')
const labelText = $('.label__text')
const cursorEl = $('.cursor')
const cursorSvg = $('.cursor svg')
const ripple = $('.ripple')
const pick = $('.ev[data-pick]')
const pickFill = $('.ev__fill', pick)
const pickText = $('.ev__text', pick)
const pop = $('.pop')

// Where the event the cursor clicks sits, in the screen, once Calendar (2) is in the middle; and its popover's spot.
function rectIn(el, ancestor) {
  let x = 0
  let y = 0
  for (let e = el; e && e !== ancestor; e = e.offsetParent) {
    x += e.offsetLeft
    y += e.offsetTop
  }
  return { x, y, w: el.offsetWidth, h: el.offsetHeight }
}
const grid = $('.grid', slots[2])
const pickInGrid = rectIn(pick, grid)
pop.style.left = `${pickInGrid.x + pickInGrid.w + 8}px`
const pickInSlot = rectIn(pick, slots[2])
const EVENT = { x: M + pickInSlot.x + pickInSlot.w * 0.42, y: TOP + pickInSlot.y + pickInSlot.h * 0.4 }
const PLACES = { rest: REST, right: { x: 1052, y: 492 }, left: { x: 26, y: 492 }, event: EVENT }

// State
let cur = 1
let hover = null // 'left' | 'right' | null
let armed = true // off after a switch until the pointer leaves the edge it's on
let mark = 'rest'
let pressed = false
let selected = false
let popOpen = false

const stripX = new Spring(-cur * STEP)
const hovL = new Spring(0, 16)
const hovR = new Spring(0, 16)
const vis = new Spring(0, 18)
const labelY = new Spring(PLACES.right.y, 22)
const focus = slots.map((_, i) => new Spring(i === cur ? 1 : 0, 12))
// The cursor: a lead spring and one following it, so a move eases out of rest and into its target.
const lead = { x: new Spring(REST.x, 8.5), y: new Spring(REST.y, 8.5) }
const pos = { x: new Spring(REST.x, 9), y: new Spring(REST.y, 9) }
const press = new Spring(0, 42, 0.75)
const rip = new Spring(1, 7.5)
let ripAt = { x: 0, y: 0 }
const sel = new Spring(0, 20)
const popS = new Spring(0, 17, 0.72)
let labelSide = 'right'

// Which edge the pointer is on, if a neighbour waits there.
function edgeUnder(x, y) {
  if (y < TOP - 10 || y > TOP + H + 10) return null
  const shift = stripX.x + cur * STEP
  if (cur + 1 < slots.length) {
    const left = M + W + GAP + shift // the right neighbour's near edge, on screen
    if (x >= Math.min(left, SCREEN - PEEK) - ZONE_SLACK) return 'right'
  }
  if (cur > 0) {
    const right = M - GAP + shift
    if (x <= Math.max(right, PEEK) + ZONE_SLACK) return 'left'
  }
  return null
}

function setHover(next) {
  if (next === hover) return
  hover = next
  stripX.set(-cur * STEP + (hover === 'right' ? -LEAN : hover === 'left' ? LEAN : 0), 13, 1)
  hovR.set(hover === 'right' ? 1 : 0)
  hovL.set(hover === 'left' ? 1 : 0)
  if (hover) {
    labelSide = hover
    labelText.textContent = names[cur + (hover === 'right' ? 1 : -1)]
    label.dataset.side = hover
    vis.set(1, 18, 1)
    mark = `hover-${hover}`
  } else vis.set(0, 24, 1)
}

function switchTo(side) {
  cur += side === 'right' ? 1 : -1
  armed = false
  hover = null
  hovR.set(0)
  hovL.set(0)
  vis.set(0, 26, 1)
  stripX.set(-cur * STEP, 9, 0.84)
  focus.forEach((f, i) => f.set(i === cur ? 1 : 0))
  wins.forEach((w, i) => w.toggleAttribute('data-active', i === cur))
  popOpen = false
  popS.set(0, 26, 1)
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
    else if (cur === 2 && Math.abs(p.x - EVENT.x) < 60 && Math.abs(p.y - EVENT.y) < 40) {
      selected = true
      popOpen = true
      sel.set(1)
      popS.set(1, 17, 0.72)
      mark = 'select'
    }
  } else if (what === 'reset') {
    // Calendar is off to the right by now: put it back as it was, unseen, so the loop ends where it began.
    selected = false
    sel.jump(0)
    popS.jump(0)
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

  for (const s of [stripX, hovL, hovR, vis, labelY, press, rip, sel, popS, ...focus]) s.step(SUB)
}

const mix = (a, b, k) => a + (b - a) * k
const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v))

function render() {
  slots.forEach((s, i) => {
    s.style.transform = `translate3d(${(M + i * STEP + stripX.x).toFixed(2)}px, 0, 0)`
    const f = clamp(focus[i].x)
    s.children[0].style.opacity = (1 - f).toFixed(3)
    s.children[1].style.opacity = f.toFixed(3)
  })

  // The mask: transparent at the screen's edge, solid FADE px in, eased so the peek's near edge still reads.
  const fl = mix(FADE_REST, FADE_HOVER, clamp(hovL.x))
  const fr = mix(FADE_REST, FADE_HOVER, clamp(hovR.x))
  const mask = `linear-gradient(to right, transparent 0px, rgb(0 0 0 / 0.6) ${(fl * 0.45).toFixed(2)}px, #000 ${fl.toFixed(2)}px, #000 ${(SCREEN - fr).toFixed(2)}px, rgb(0 0 0 / 0.6) ${(SCREEN - fr * 0.45).toFixed(2)}px, transparent ${SCREEN}px)`
  strip.style.maskImage = mask
  strip.style.webkitMaskImage = mask

  // The label: beside the pointer, toward the window it goes to, and slides a little that way as it comes in.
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

  const s = clamp(sel.x)
  pickFill.style.opacity = s.toFixed(3)
  pickText.style.color = `color-mix(in srgb, #ffffff ${(s * 100).toFixed(1)}%, color-mix(in srgb, var(--c) 72%, #000))`
  const p = popS.x
  pop.style.opacity = clamp(p * 1.4).toFixed(3)
  pop.style.transform = `translateX(${((1 - p) * -8).toFixed(2)}px) scale(${(0.94 + 0.06 * p).toFixed(4)})`

  document.body.dataset.mark = mark
  window.__peek = {
    t: simT,
    loop: LOOP,
    mark,
    hover,
    cur,
    cursor: [pos.x.x, pos.y.x],
    pressed,
    strip: stripX.x,
    event: [EVENT.x, EVENT.y],
    selected,
    // For compose.py: where the edges the camera leans into are, and its shot once the windows have slid over.
    edges: [0, SCREEN],
    mid: [552, 540, 1.1],
  }
}

function start() {
  wins.forEach((w, i) => w.toggleAttribute('data-active', i === cur))
  pop.style.top = `${pickInGrid.y + pickInGrid.h / 2 - pop.offsetHeight / 2}px`

  const params = new URLSearchParams(location.search)
  const frozen = params.get('t')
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

// Measure and start once Inter has loaded, so the label and the popover are sized in it.
document.fonts
  .load('13px InterVariable')
  .then(() => document.fonts.ready)
  .then(start)

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { NEAR_BOTTOM, SETTLE_MS, stickToBottom, type ScrollBox } from './stickToBottom'

/** A scroll container that clamps like a browser and records animated scrolls. */
function fakeBox(scrollHeight: number, clientHeight = 500) {
  let top = 0
  const smooth: number[] = []
  const box = {
    scrollHeight,
    clientHeight,
    get scrollTop() {
      return top
    },
    set scrollTop(value: number) {
      top = Math.max(0, Math.min(value, box.scrollHeight - box.clientHeight))
    },
    scrollTo({ top: to, behavior }: { top: number; behavior: 'auto' | 'smooth' }) {
      if (behavior === 'smooth') smooth.push(to)
      box.scrollTop = to
    },
  } satisfies ScrollBox
  return { box, smooth }
}

function clock(start = 0) {
  let t = start
  return { now: () => t, advance: (ms: number) => (t += ms) }
}

test('a conversation opens at its latest message, without animating', () => {
  const { box, smooth } = fakeBox(5000)
  const stick = stickToBottom(box, { reduced: () => false, now: clock().now })
  assert.equal(box.scrollTop, 4500)
  assert.equal(stick.pinned, true)
  assert.deepEqual(smooth, [])
})

test('content that loads late while the page settles snaps to the end instead of scrolling there', () => {
  const { box, smooth } = fakeBox(5000)
  const time = clock()
  const stick = stickToBottom(box, { reduced: () => false, now: time.now })
  box.scrollHeight = 7000 // an image above finished loading
  time.advance(SETTLE_MS / 2)
  stick.onResize()
  stick.onScroll()
  assert.equal(box.scrollTop, 6500)
  assert.deepEqual(smooth, [])
})

test('once settled, a new message while at the bottom follows it with a smooth scroll', () => {
  const { box, smooth } = fakeBox(5000)
  const time = clock()
  const stick = stickToBottom(box, { reduced: () => false, now: time.now })
  time.advance(SETTLE_MS + 1)
  box.scrollHeight = 5300
  stick.onResize()
  assert.deepEqual(smooth, [5300])
  assert.equal(box.scrollTop, 4800)
})

test('with reduced motion, following a new message jumps instead of animating', () => {
  const { box, smooth } = fakeBox(5000)
  const time = clock()
  const stick = stickToBottom(box, { reduced: () => true, now: time.now })
  time.advance(SETTLE_MS + 1)
  box.scrollHeight = 5300
  stick.onResize()
  assert.deepEqual(smooth, [])
  assert.equal(box.scrollTop, 4800)
})

test('scrolling up to read history stays put while new messages stream in', () => {
  const { box, smooth } = fakeBox(5000)
  const time = clock()
  const stick = stickToBottom(box, { reduced: () => false, now: time.now })
  box.scrollTop = 1000
  stick.onScroll()
  assert.equal(stick.pinned, false)
  for (const height of [5200, 5400, 9000]) {
    box.scrollHeight = height
    stick.onResize()
  }
  assert.equal(box.scrollTop, 1000)
  assert.deepEqual(smooth, [])
  // Even while the page is still settling: reading wins.
  time.advance(SETTLE_MS * 2)
  box.scrollHeight = 9500
  stick.onResize()
  assert.equal(box.scrollTop, 1000)
})

test('a small nudge up near the end keeps following; scrolling back down pins again', () => {
  const { box } = fakeBox(5000)
  const stick = stickToBottom(box, { reduced: () => false, now: clock().now })
  box.scrollTop = 4500 - (NEAR_BOTTOM - 20)
  stick.onScroll()
  assert.equal(stick.pinned, true)
  box.scrollTop = 2000
  stick.onScroll()
  assert.equal(stick.pinned, false)
  box.scrollTop = 4490
  stick.onScroll()
  assert.equal(stick.pinned, true)
  box.scrollHeight = 6000
  stick.onResize()
  assert.equal(box.scrollTop, 5500)
})

test('content shrinking at the bottom (a report folding) does not count as scrolling away', () => {
  const { box } = fakeBox(5000)
  const stick = stickToBottom(box, { reduced: () => false, now: clock().now })
  box.scrollHeight = 4000
  box.scrollTop = box.scrollTop // the browser clamps
  stick.onScroll()
  assert.equal(stick.pinned, true)
  assert.equal(box.scrollTop, 3500)
})

test('a short conversation that fits needs no scrolling', () => {
  const { box, smooth } = fakeBox(300)
  const stick = stickToBottom(box, { reduced: () => false, now: clock().now })
  assert.equal(box.scrollTop, 0)
  stick.onResize()
  assert.deepEqual(smooth, [])
})

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { GESTURE_GAP, losesText, sideButton, trackSwipe, type Direction, type Swipe } from './gestures'

const nothingScrolls = () => false

/** Feeds wheel deltas 16 ms apart, as a trackpad sends them, and collects where they went. */
function play(deltas: [dx: number, dy: number][], scrolls: (way: 'left' | 'right') => boolean = nothingScrolls, start = 0) {
  let swipe: Swipe | undefined
  const went: Direction[] = []
  deltas.forEach(([dx, dy], i) => {
    const result = trackSwipe(swipe, { at: start + i * 16, dx, dy, scrolls })
    swipe = result.swipe
    if (result.go) went.push(result.go)
  })
  return { went, swipe }
}

const repeat = (times: number, delta: [number, number]) => Array.from({ length: times }, () => delta)

test('the side buttons are Back (3) and Forward (4); the others are clicks', () => {
  assert.equal(sideButton(3), 'back')
  assert.equal(sideButton(4), 'forward')
  for (const button of [0, 1, 2]) assert.equal(sideButton(button), undefined)
})

test('a sideways swipe past the left edge goes back, past the right edge forward', () => {
  assert.deepEqual(play(repeat(10, [-20, 0])).went, ['back'])
  assert.deepEqual(play(repeat(10, [20, 1])).went, ['forward'])
})

test('one swipe goes once, however long its momentum runs', () => {
  assert.deepEqual(play(repeat(80, [-20, 0])).went, ['back'])
})

test('a pause ends the gesture, so the next swipe goes again', () => {
  const first = play(repeat(10, [-20, 0]))
  const later = trackSwipe(first.swipe, { at: 160 + GESTURE_GAP + 1, dx: -150, dy: 0, scrolls: nothingScrolls })
  assert.equal(later.go, 'back')
})

test('a short nudge sideways does nothing', () => {
  assert.deepEqual(play(repeat(5, [-20, 0])).went, [])
})

test('scrolling up and down never goes, even with some drift sideways', () => {
  assert.deepEqual(play(repeat(40, [-8, 30])).went, [])
})

test('a gesture that starts up-and-down stays a scroll when it turns sideways', () => {
  assert.deepEqual(play([...repeat(3, [0, 20]), ...repeat(20, [-30, 0])]).went, [])
})

test('sideways over something that can still scroll that way is its scroll, even after it hits the edge', () => {
  let room = 100
  const board = (way: 'left' | 'right') => way === 'left' && room > 0
  const deltas = repeat(20, [-20, 0])
  let swipe: Swipe | undefined
  const went: Direction[] = []
  deltas.forEach(([dx, dy], i) => {
    const result = trackSwipe(swipe, { at: i * 16, dx, dy, scrolls: board })
    room += dx
    swipe = result.swipe
    if (result.go) went.push(result.go)
  })
  assert.deepEqual(went, [])
  // At the edge, a fresh swipe goes back.
  assert.deepEqual(play(repeat(10, [-20, 0]), board, 1000).went, ['back'])
})

test('a board that can only scroll right still lets you swipe back', () => {
  const atLeftEdge = (way: 'left' | 'right') => way === 'right'
  assert.deepEqual(play(repeat(10, [-20, 0]), atLeftEdge).went, ['back'])
})

test('turning around mid-swipe does not go the other way', () => {
  assert.deepEqual(play([...repeat(3, [-10, 0]), ...repeat(20, [20, 0])]).went, [])
})

test('leaving a field loses text only when the text lives in it alone', () => {
  assert.equal(losesText({ kind: 'textarea', text: 'half a reply', keeps: false }), true)
  assert.equal(losesText({ kind: 'input', type: 'text', text: 'a token', keeps: false }), true)
  assert.equal(losesText({ kind: 'editable', text: 'notes', keeps: false }), true)
  // Empty, kept as you type, or not text at all.
  assert.equal(losesText({ kind: 'textarea', text: '  \n', keeps: false }), false)
  assert.equal(losesText({ kind: 'textarea', text: 'saved as typed', keeps: true }), false)
  assert.equal(losesText({ kind: 'input', type: 'range', text: '50', keeps: false }), false)
  assert.equal(losesText({ kind: 'input', type: 'checkbox', text: 'on', keeps: false }), false)
  assert.equal(losesText({ kind: 'select', text: 'Todo', keeps: false }), false)
})

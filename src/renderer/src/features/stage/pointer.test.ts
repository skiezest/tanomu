import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pointer as timing } from '../../ds/motion'
import { FRESH_MS, anchorFor, hurriedTravel, nextStep, unseenActions, arcControl, arcPath, arcPoint, easeInOut, endOf, heading, isFresh, isStroke, keyLabel, revealDuration, scrollDirection, tilt, travelDuration, windUp } from './pointer'

test('the arc starts and ends on its points and bows upward on a sideways move', () => {
  const from = { x: 0, y: 100 }
  const to = { x: 200, y: 100 }
  const control = arcControl(from, to)
  assert.ok(control.y < 100, 'bows up, like a hand lifting')
  assert.equal(control.x, 100)
  assert.deepEqual(arcPoint(from, control, to, 0), from)
  assert.deepEqual(arcPoint(from, control, to, 1), to)
  assert.ok(arcPoint(from, control, to, 0.5).y < 100)
  // The same move backwards bows the same way, so a back-and-forth reads as one gesture.
  assert.ok(arcControl(to, from).y < 100)
})

test('the bow grows with distance but is capped, and a non-move has no arc', () => {
  const short = arcControl({ x: 0, y: 0 }, { x: 50, y: 0 })
  const long = arcControl({ x: 0, y: 0 }, { x: 2000, y: 0 })
  assert.equal(Math.round(-short.y), 8)
  assert.equal(Math.round(-long.y), 56)
  assert.deepEqual(arcControl({ x: 3, y: 4 }, { x: 3, y: 4 }), { x: 3, y: 4 })
  assert.equal(arcPath({ x: 0, y: 0 }, { x: 100, y: 0 }), 'M0 0Q50 -16 100 0')
})

test('every hop takes at most the motion cap, short ones less', () => {
  assert.equal(travelDuration(0), timing.travelMin)
  assert.ok(travelDuration(200) > travelDuration(20))
  assert.equal(travelDuration(5000), timing.travelMax)
  assert.ok(timing.travelMax <= 200 && timing.press <= 200 && timing.release <= 200 && timing.hold <= 200 && timing.anticipate <= 200)
})

test('winds up against the direction of travel and leans into it', () => {
  assert.deepEqual(windUp({ x: 0, y: 0 }, { x: 400, y: 0 }), { x: -5, y: 0 })
  assert.deepEqual(windUp({ x: 0, y: 0 }, { x: 0, y: 0 }), { x: 0, y: 0 })
  assert.equal(tilt({ x: 0, y: 0 }, { x: 400, y: 0 }), 9)
  assert.equal(tilt({ x: 400, y: 0 }, { x: 0, y: 0 }), -9)
  assert.equal(tilt({ x: 0, y: 0 }, { x: 0, y: 400 }), 0, 'a straight drop does not lean')
  assert.ok(Math.abs(tilt({ x: 0, y: 0 }, { x: 24, y: 0 })) < 1.5, 'short hops barely lean')
  assert.equal(heading({ x: 0, y: 0 }, { x: 0, y: 10 }), 90)
})

test('eases in and out symmetrically', () => {
  assert.equal(easeInOut(0), 0)
  assert.equal(easeInOut(1), 1)
  assert.equal(easeInOut(0.5), 0.5)
  assert.ok(easeInOut(0.1) < 0.1 && easeInOut(0.9) > 0.9)
})

test('replays only actions that just happened', () => {
  assert.ok(isFresh({ at: 1000 }, 1000 + FRESH_MS - 1))
  assert.ok(!isFresh({ at: 1000 }, 1000 + FRESH_MS))
})

test('reads scroll directions, defaulting to down', () => {
  assert.deepEqual(scrollDirection('up'), { x: 0, y: -1 })
  assert.deepEqual(scrollDirection('left'), { x: -1, y: 0 })
  assert.deepEqual(scrollDirection(undefined), { x: 0, y: 1 })
})

test('types short text quickly and long text within the cap', () => {
  assert.equal(revealDuration('Hi'), 48)
  assert.equal(revealDuration('A much longer sentence than that'), timing.typeReveal)
})

test('effects without a point sit by the pointer, else low on the screen', () => {
  const screen = { left: 10, top: 20, width: 400, height: 800 }
  assert.deepEqual(anchorFor({ x: 50, y: 60 }, screen), { x: 50, y: 60 })
  assert.deepEqual(anchorFor(undefined, screen), { x: 210, y: 20 + 800 * 0.82 })
})

test('prints keys the way a key cap does', () => {
  assert.equal(keyLabel('Enter'), '↵ Return')
  assert.equal(keyLabel('Meta+A'), '⌘A')
  assert.equal(keyLabel('Shift+Tab'), '⇧⇥ Tab')
  assert.equal(keyLabel('ArrowDown'), '↓')
  assert.equal(keyLabel('a'), 'A')
  assert.equal(keyLabel('+'), '+')
  assert.equal(keyLabel('F5'), 'F5')
})

test('a swipe leaves the pointer where it ended', () => {
  assert.deepEqual(endOf({ kind: 'swipe', x: 300, y: 400, toX: 80, toY: 400 }), { x: 80, y: 400 })
  assert.deepEqual(endOf({ kind: 'tap', x: 1, y: 2 }), { x: 1, y: 2 })
})

test('a drag ends where it was dropped, like a swipe', () => {
  assert.equal(isStroke({ kind: 'drag', toX: 10, toY: 20 }), true)
  assert.equal(isStroke({ kind: 'drag' }), false, 'a drag without an end has nowhere to go')
  assert.equal(isStroke({ kind: 'click', toX: 10, toY: 20 }), false)
  assert.deepEqual(endOf({ kind: 'drag', x: 1, y: 2, toX: 10, toY: 20 }), { x: 10, y: 20 })
})

test('the pointer picks up every action since the last one it handled', () => {
  const recent = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
  assert.deepEqual(unseenActions(recent, 'a'), [{ id: 'b' }, { id: 'c' }])
  assert.deepEqual(unseenActions(recent, 'c'), [])
  // The handled one already dropped out: more came than recent holds.
  assert.deepEqual(unseenActions(recent, 'z'), recent)
})

test('a queue of steps plays in order, hurrying while more wait and skipping stale ones but never the last', () => {
  const now = 10_000
  const queue = [{ at: now - FRESH_MS - 1 }, { at: now - 100 }, { at: now - 50 }]
  assert.deepEqual(nextStep(queue, now), { step: { at: now - 100 }, hurry: true })
  assert.deepEqual(nextStep(queue, now), { step: { at: now - 50 }, hurry: false })
  assert.equal(nextStep(queue, now), undefined)
  const stale = [{ at: 0 }]
  assert.deepEqual(nextStep(stale, now), { step: { at: 0 }, hurry: false })
  assert.ok(hurriedTravel(300) < travelDuration(300))
  assert.ok(hurriedTravel(0) > 0)
})

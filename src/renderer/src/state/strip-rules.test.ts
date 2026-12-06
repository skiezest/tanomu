import assert from 'node:assert/strict'
import { test } from 'node:test'
import { STRIP, lipStretch, needsStrip, parkedEnd, pullSlides } from './strip-rules'

const all = { sidebar: true, graph: true, delegate: true }
const width = (body: number) => ({ body, sidebar: 212, dock: STRIP.dock })

test('four columns in a 1,320px window take turns; on a big display they all show', () => {
  assert.equal(needsStrip(all, width(1320)), true)
  assert.equal(needsStrip(all, width(1512)), true)
  assert.equal(needsStrip(all, width(1600)), false)
  assert.equal(needsStrip(all, width(1728)), false)
})

test('three columns never slide: the graph hidden, the sidebar hidden, or the Delegate floating or closed', () => {
  assert.equal(needsStrip({ ...all, graph: false }, width(1100)), false)
  assert.equal(needsStrip({ ...all, sidebar: false }, width(1100)), false)
  assert.equal(needsStrip({ ...all, delegate: false }, width(1100)), false)
  // Not measured yet: nothing moves before the first layout.
  assert.equal(needsStrip(all, width(0)), false)
})

test('the end that is not in view waits at its edge', () => {
  assert.equal(parkedEnd({ active: true, end: 'delegate' }), 'sidebar')
  assert.equal(parkedEnd({ active: true, end: 'sidebar' }), 'delegate')
  assert.equal(parkedEnd({ active: false, end: 'delegate' }), undefined)
})

test('a pulled edge follows the pointer at first, then resists, and never runs past its limit', () => {
  assert.equal(lipStretch(-10), 0)
  assert.ok(lipStretch(4) > 3.5)
  assert.ok(lipStretch(400) < 40)
  assert.ok(lipStretch(80) > lipStretch(40))
})

test('letting go slides when pulled far enough or flicked, and settles back otherwise', () => {
  assert.equal(pullSlides(40, 0), true)
  assert.equal(pullSlides(10, 0), false)
  assert.equal(pullSlides(10, 0.1), true)
  assert.equal(pullSlides(30, -0.2), false)
})

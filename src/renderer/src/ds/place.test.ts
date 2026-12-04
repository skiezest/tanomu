import { test } from 'node:test'
import assert from 'node:assert/strict'
import { place } from './place'

const viewport = { width: 1280, height: 800 }
/** A 184 × 30 select near the right of a settings card. */
const trigger = { top: 400, bottom: 430, left: 971, right: 1155 }
const menu = { width: 320, height: 260 }

test('an end-aligned menu lines up with its trigger’s right edge, just below it', () => {
  const at = place(trigger, menu, 'bottom-end', viewport)
  assert.equal(at.left + menu.width, trigger.right)
  assert.equal(at.top, trigger.bottom + 4)
  assert.equal(at.origin, 'top right')
})

test('a start-aligned menu lines up with its trigger’s left edge', () => {
  const at = place(trigger, menu, 'bottom-start', { width: 1600, height: 800 })
  assert.equal(at.left, trigger.left)
  assert.equal(at.origin, 'top left')
})

test('with no room below, it opens above and grows from its bottom edge', () => {
  const low = { top: 700, bottom: 730, left: 971, right: 1155 }
  const at = place(low, menu, 'bottom-end', viewport)
  assert.equal(at.top + menu.height, low.top - 4)
  assert.equal(at.origin, 'bottom right')
})

test('it stays 8px inside the window', () => {
  const nearLeft = { top: 100, bottom: 130, left: 0, right: 40 }
  assert.equal(place(nearLeft, menu, 'bottom-end', viewport).left, 8)
  const nearRight = { top: 100, bottom: 130, left: 1200, right: 1270 }
  assert.equal(place(nearRight, menu, 'bottom-start', viewport).left, viewport.width - menu.width - 8)
})

test('a side menu opens to the right, or to the left when the window ends', () => {
  const row = { top: 100, bottom: 130, left: 200, right: 400 }
  assert.equal(place(row, menu, 'right-start', viewport).left, row.right + 4)
  const edge = { top: 100, bottom: 130, left: 900, right: 1100 }
  assert.equal(place(edge, menu, 'right-start', viewport).left, edge.left - menu.width - 4)
})

test('a menu opened from the foot of the window lines its bottom up with its button and grows upwards', () => {
  const footer = { top: 760, bottom: 788, left: 12, right: 40 }
  const at = place(footer, menu, 'right-end', viewport)
  assert.equal(at.left, footer.right + 4)
  assert.equal(at.top + menu.height, footer.bottom)
  assert.equal(at.origin, 'bottom left')
})

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { matchDevice } from '../../ds/device'
import { CAPTION_SPACE, DEVICE_MARGIN, WINDOW_BAR, fitDevice, fitInside, fitMacWindow, fitWindow, toBox, toSurface } from './fit'

test('fits a wide page into a tall pane, centered', () => {
  const fit = fitInside({ width: 640, height: 800 }, { width: 1280, height: 800 })
  assert.deepEqual(fit, { left: 0, top: 200, width: 640, height: 400, scale: 0.5 })
})

test('maps clicks to surface coordinates and back', () => {
  const fit = fitInside({ width: 640, height: 800 }, { width: 1280, height: 800 })
  assert.deepEqual(toSurface({ x: 320, y: 400 }, fit), { x: 640, y: 400 })
  assert.equal(toSurface({ x: 320, y: 100 }, fit), null, 'the letterbox is not the page')
  assert.deepEqual(toBox({ x: 640, y: 400 }, fit), { x: 320, y: 400 })
})

test('an empty box or surface fits nothing', () => {
  const fit = fitInside({ width: 0, height: 100 }, { width: 10, height: 10 })
  assert.equal(fit.scale, 0)
  assert.equal(toSurface({ x: 1, y: 1 }, fit), null)
})

test('a framed simulator keeps input mapped to the screen, not the bezel', () => {
  const match = matchDevice(402, 874, { points: true })!
  const placed = fitDevice({ width: 600, height: 1000 }, { width: 402, height: 874 }, match)
  assert.ok(placed.outer.width <= 600 - 2 * DEVICE_MARGIN && placed.outer.height <= 1000 - 2 * DEVICE_MARGIN)
  assert.ok(placed.screen.left > placed.outer.left, 'the screen sits inside the bezel')
  assert.deepEqual(toSurface({ x: placed.screen.left + 1, y: placed.screen.top + 1 }, placed.screen), { x: Math.round(1 / placed.screen.scale), y: Math.round(1 / placed.screen.scale) })
  assert.equal(toSurface({ x: placed.outer.left + 1, y: placed.outer.top + 1 }, placed.screen), null, 'a click on the bezel is not a tap')
})

test('keeps room under a framed device for its caption', () => {
  const match = matchDevice(402, 874, { points: true })!
  const placed = fitDevice({ width: 600, height: 1000 }, { width: 402, height: 874 }, match, CAPTION_SPACE)
  assert.ok(placed.outer.top + placed.outer.height <= 1000 - DEVICE_MARGIN - CAPTION_SPACE + 0.001)
})

test('a page sits under its window bar, the two centred together', () => {
  const placed = fitWindow({ width: 680, height: 800 }, { width: 1280, height: 800 }, 12, CAPTION_SPACE)
  const width = 680 - 2 * DEVICE_MARGIN
  assert.equal(placed.screen.width, width)
  assert.equal(placed.screen.scale, width / 1280)
  assert.equal(placed.screen.top, placed.outer.top + WINDOW_BAR, 'the page starts under the bar')
  assert.equal(placed.outer.height, placed.screen.height + WINDOW_BAR)
  const free = 800 - 2 * DEVICE_MARGIN - CAPTION_SPACE - placed.outer.height
  assert.equal(Math.round(placed.outer.top - DEVICE_MARGIN), Math.round(free / 2), 'centred above the caption')
  assert.equal(toSurface({ x: placed.screen.left + 1, y: placed.outer.top + 1 }, placed.screen), null, 'a click on the bar is not a click on the page')
  assert.equal(placed.radius, 12)
})

test('a Mac window is its own frame: no bar of ours, centred above its caption', () => {
  const placed = fitMacWindow({ width: 680, height: 800 }, { width: 1280, height: 800 }, 12, CAPTION_SPACE)
  const width = 680 - 2 * DEVICE_MARGIN
  assert.equal(placed.screen.width, width)
  assert.deepEqual(placed.outer, { left: placed.screen.left, top: placed.screen.top, width: placed.screen.width, height: placed.screen.height })
  const free = 800 - 2 * DEVICE_MARGIN - CAPTION_SPACE - placed.outer.height
  assert.equal(Math.round(placed.outer.top - DEVICE_MARGIN), Math.round(free / 2))
  assert.equal(placed.radius, 12)
})

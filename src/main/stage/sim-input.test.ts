import assert from 'node:assert/strict'
import { test } from 'node:test'
import { checkPoint, pointSize, screenScale, swipeCommand, tapCommand, typeCommand } from './sim-input'

test('builds AXe and idb commands in points', () => {
  assert.deepEqual(tapCommand('axe', 'U', 100.4, 200.6), ['axe', ['tap', '-x', '100', '-y', '201', '--udid', 'U']])
  assert.deepEqual(tapCommand('idb', 'U', 1, 2), ['idb', ['ui', 'tap', '1', '2', '--udid', 'U']])
  assert.deepEqual(tapCommand('axe', 'U', 1, 2, 0.1), ['axe', ['tap', '-x', '1', '-y', '2', '--udid', 'U']], 'a short hold is still a tap')
  assert.deepEqual(tapCommand('axe', 'U', 1, 2, 0.8), ['axe', ['touch', '-x', '1', '-y', '2', '--down', '--up', '--delay', '0.8', '--udid', 'U']])
  assert.deepEqual(tapCommand('idb', 'U', 1, 2, 9), ['idb', ['ui', 'tap', '1', '2', '--duration', '5', '--udid', 'U']])
  assert.deepEqual(swipeCommand('axe', 'U', { fromX: 10, fromY: 600, toX: 10, toY: 100 }), [
    'axe',
    ['swipe', '--start-x', '10', '--start-y', '600', '--end-x', '10', '--end-y', '100', '--duration', '0.3', '--udid', 'U'],
  ])
  assert.deepEqual(swipeCommand('idb', 'U', { fromX: 1, fromY: 2, toX: 3, toY: 4, duration: 99 }), ['idb', ['ui', 'swipe', '1', '2', '3', '4', '--duration', '5', '--udid', 'U']])
  assert.deepEqual(typeCommand('axe', 'U', 'hi there'), ['axe', ['type', 'hi there', '--udid', 'U']])
  assert.deepEqual(typeCommand('idb', 'U', 'hi'), ['idb', ['ui', 'text', 'hi', '--udid', 'U']])
})

test('infers the screen scale from screenshot pixels', () => {
  assert.equal(screenScale(1206, 2622), 3) // iPhone 17 Pro
  assert.equal(screenScale(1320, 2868), 3) // Pro Max
  assert.equal(screenScale(750, 1334), 2) // iPhone SE
  assert.equal(screenScale(1488, 2266), 2) // iPad mini
  assert.equal(screenScale(2732, 2048), 2) // iPad Pro, landscape
  assert.deepEqual(pointSize(1206, 2622), { width: 402, height: 874 })
})

test('rejects taps off the screen, pointing at pixels vs points', () => {
  assert.doesNotThrow(() => checkPoint(200, 800, { width: 402, height: 874 }))
  assert.throws(() => checkPoint(600, 1800, { width: 402, height: 874 }), /points, not pixels/)
  assert.throws(() => checkPoint(Number.NaN, 1), /non-negative/)
  assert.doesNotThrow(() => checkPoint(5000, 5000))
})

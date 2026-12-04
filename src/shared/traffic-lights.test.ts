import { test } from 'node:test'
import assert from 'node:assert/strict'
import { smallTrafficLights } from './traffic-lights'

test('macOS before 26 draws the small traffic lights', () => {
  assert.equal(smallTrafficLights('15.6.1'), true)
  assert.equal(smallTrafficLights('12.0'), true)
})

test('macOS 26 and later draw the large ones', () => {
  assert.equal(smallTrafficLights('26.0.0'), false)
  assert.equal(smallTrafficLights('27.0'), false)
})

test('an unreadable version counts as current macOS', () => {
  assert.equal(smallTrafficLights(''), false)
  assert.equal(smallTrafficLights('unknown'), false)
})

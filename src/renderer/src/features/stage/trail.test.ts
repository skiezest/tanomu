import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { StageAction } from '@shared/bridge'
import { TRAIL_LENGTH, TRAIL_LIFETIME_MS, addToTrail, describeAction, markerOpacity, pruneTrail, shortUrl, trailPoints } from './trail'

const action = (id: string, at: number, fields: Partial<StageAction> = {}): StageAction => ({ id, kind: 'click', by: 'agent', x: 10, y: 20, at, ...fields })

test('adds actions newest last and ignores repeats', () => {
  const trail = addToTrail(addToTrail([], action('a', 0), 0), action('b', 100), 100)
  assert.deepEqual(trail.map((a) => a.id), ['a', 'b'])
  assert.equal(addToTrail(trail, action('b', 100), 200).length, 2)
})

test('drops faded markers and keeps the trail short', () => {
  const trail = Array.from({ length: TRAIL_LENGTH + 3 }, (_, i) => action(`m${i}`, i))
  assert.equal(pruneTrail(trail, 20).length, TRAIL_LENGTH)
  assert.equal(pruneTrail(trail, 20)[0].id, 'm3')
  assert.deepEqual(pruneTrail([action('old', 0), action('new', 5000)], TRAIL_LIFETIME_MS + 1).map((a) => a.id), ['new'])
})

test('the newest marker is brightest and every marker fades with age', () => {
  const trail = [action('a', 0), action('b', 0), action('c', 0)]
  const at0 = trail.map((a, i) => markerOpacity(a, i, trail.length, 0))
  assert.deepEqual(at0, [0.35, 0.68, 1])
  assert.ok(markerOpacity(trail[2], 2, 3, TRAIL_LIFETIME_MS / 2) < 1)
  assert.equal(markerOpacity(trail[2], 2, 3, TRAIL_LIFETIME_MS), 0)
})

test('joins only actions with a point', () => {
  assert.deepEqual(trailPoints([action('a', 0), action('k', 0, { kind: 'key', x: undefined, y: undefined }), action('b', 0, { x: 5, y: 6 })]), [
    { x: 10, y: 20 },
    { x: 5, y: 6 },
  ])
})

test('describes actions for the breadcrumb', () => {
  assert.equal(describeAction(action('a', 0)), 'Clicked')
  assert.equal(describeAction(action('a', 0, { kind: 'type', label: 'ada@example.com is my long email' })), 'Typed “ada@example.com is my lo…”')
  assert.equal(describeAction(action('a', 0, { kind: 'key', label: 'Enter' })), 'Pressed ↵ Return')
  assert.equal(describeAction(action('a', 0, { kind: 'key', label: 'Meta+a' })), 'Pressed ⌘A')
  assert.equal(describeAction(action('a', 0, { kind: 'press', duration: 800 })), 'Long-pressed')
  assert.equal(describeAction(action('a', 0, { kind: 'navigate', label: 'http://localhost:5173/settings?x=1' })), 'Opened localhost:5173/settings')
  assert.equal(describeAction(action('a', 0, { by: 'user', kind: 'tap' })), 'You tapped')
  assert.equal(describeAction(action('a', 0, { kind: 'paste', label: 'https://ci.example.com' })), 'Pasted “https://ci.example.com”')
  assert.equal(describeAction(action('a', 0, { kind: 'drag' })), 'Dragged')
  assert.equal(shortUrl('about:blank'), 'about:blank')
})

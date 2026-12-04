import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pendingMoves, settle } from './settle'

const columns = new Set(['inbox', 'working', 'input', 'review', 'done'])
const none = new Set<string>()
const noDirect = new Map<string, string>()

test('cards nobody is touching move as soon as their status changes', () => {
  assert.deepEqual(settle({ a: 'review' }, { a: 'working' }, none, noDirect, columns), { a: 'review' })
})

test('a card under the pointer or keyboard focus waits until it is let go', () => {
  const held = settle({ a: 'review', b: 'review' }, { a: 'working', b: 'working' }, new Set(['a']), noDirect, columns)
  assert.deepEqual(held, { a: 'working', b: 'review' })
  assert.deepEqual([...pendingMoves({ a: 'review', b: 'review' }, held)], [['a', 'review']])
  assert.deepEqual(settle({ a: 'review' }, held, none, noDirect, columns), { a: 'review' })
})

test('a move the user made by hand applies at once', () => {
  assert.deepEqual(settle({ a: 'done' }, { a: 'review' }, new Set(['a']), new Map([['a', 'done']]), columns), { a: 'done' })
})

test('new cards appear where they belong', () => {
  assert.deepEqual(settle({ a: 'working' }, {}, new Set(['a']), noDirect, columns), { a: 'working' })
})

test('a card is not held in a column that is no longer on screen', () => {
  assert.deepEqual(settle({ a: 'working' }, { a: 'canceled' }, new Set(['a']), noDirect, columns), { a: 'working' })
})

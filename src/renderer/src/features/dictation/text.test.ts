import assert from 'node:assert/strict'
import { test } from 'node:test'
import { placeDictation, settleDictation } from './text'

test('streams partials into an empty field, each replacing the last', () => {
  let placed = placeDictation('', { start: 0, text: '' }, 'Fix', 0)
  placed = placeDictation(placed.value, placed.live, 'Fix the crash', 0)
  assert.equal(placed.value, 'Fix the crash')
  assert.equal(placed.caret, 13)
})

test('inserts at the caret and keeps what was typed around it', () => {
  const value = 'Please the login page.'
  const placed = placeDictation(value, { start: 6, text: '' }, 'check', 6)
  assert.equal(placed.value, 'Please check the login page.')
  assert.equal(placed.caret, 12)
})

test('pads words so they never glue onto text on either side', () => {
  const placed = placeDictation('Fixit', { start: 3, text: '' }, 'the', 3)
  assert.equal(placed.value, 'Fix the it')
  assert.equal(placed.caret, 7)
})

test('a final settles the utterance and the next one follows it', () => {
  const first = placeDictation('Note:', { start: 5, text: '' }, 'ship it.', 5)
  const second = placeDictation(first.value, settleDictation(first), 'Then test.', 0)
  assert.equal(second.value, 'Note: ship it. Then test.')
})

test('an empty partial removes the live words again', () => {
  const placed = placeDictation('Hi', { start: 2, text: '' }, 'there', 2)
  assert.equal(placeDictation(placed.value, placed.live, '  ', 0).value, 'Hi')
})

test('starts afresh at the caret when the field changed under the live text', () => {
  const placed = placeDictation('ab', { start: 1, text: ' gone ' }, 'x', 2)
  assert.equal(placed.value, 'ab x')
  assert.deepEqual(placed.live, { start: 2, text: ' x' })
})

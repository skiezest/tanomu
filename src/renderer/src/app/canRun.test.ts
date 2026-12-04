import assert from 'node:assert/strict'
import { test } from 'node:test'
import { canRun } from './canRun'

test('a command with no conditions runs, typing or not', () => {
  assert.equal(canRun({}, false), true)
  assert.equal(canRun({}, true), true)
})

test('when() decides, typing or not', () => {
  assert.equal(canRun({ when: () => false }, false), false)
  assert.equal(canRun({ when: () => true }, true), true)
})

test('a command whose keys belong to the text field stands aside while typing', () => {
  const back = { when: () => true, notWhileTyping: true }
  assert.equal(canRun(back, false), true)
  assert.equal(canRun(back, true), false)
  // Not runnable anyway: typing changes nothing.
  assert.equal(canRun({ when: () => false, notWhileTyping: true }, false), false)
})

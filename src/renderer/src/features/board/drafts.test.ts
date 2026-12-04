import assert from 'node:assert/strict'
import { test } from 'node:test'
import { forgetDraft, keepDraft, keptDraft } from './drafts'

test('a half-written reply is kept under its key until it is emptied', () => {
  keepDraft('t1', 'Use the brand gradient, and')
  assert.equal(keptDraft('t1'), 'Use the brand gradient, and')
  assert.equal(keptDraft('t2'), undefined)
  keepDraft('t1', '')
  assert.equal(keptDraft('t1'), undefined)
})

test('files are kept with a reply, and an empty list is dropped', () => {
  keepDraft('t1:files', [{ id: 'a' }])
  assert.deepEqual(keptDraft('t1:files'), [{ id: 'a' }])
  keepDraft('t1:files', [])
  assert.equal(keptDraft('t1:files'), undefined)
})

test('a box closed with Esc forgets its draft; other boxes keep theirs', () => {
  keepDraft('t1:card', 'never mind')
  keepDraft('t1', 'still writing')
  forgetDraft('t1:card')
  assert.equal(keptDraft('t1:card'), undefined)
  assert.equal(keptDraft('t1'), 'still writing')
})

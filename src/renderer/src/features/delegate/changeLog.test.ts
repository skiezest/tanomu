import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { DelegateChange, DelegateMessage } from '@shared/types'
import { lastUndoable, openFrom, pendingChanges, withChangeState } from './changeLog'

const change = (id: string, state: DelegateChange['state'] = 'applied'): DelegateChange => ({ id, summary: id, state })
const user = (id: string): DelegateMessage => ({ id, author: 'user', text: id, createdAt: '' })
const reply = (id: string, changes: DelegateChange[] = []): DelegateMessage => ({ id, author: 'delegate', text: id, createdAt: '', changes })

test('undo picks the newest applied change it can undo', () => {
  const messages = [reply('m1', [change('a'), change('b')]), reply('m2', [change('c'), change('d', 'undone')])]
  assert.deepEqual(lastUndoable(messages, () => true), { messageId: 'm2', changeId: 'c' })
  assert.deepEqual(lastUndoable(messages, (id) => id !== 'c'), { messageId: 'm1', changeId: 'b' })
  assert.equal(lastUndoable(messages, () => false), undefined)
})

test('pending and cancelled changes are never undone', () => {
  assert.equal(lastUndoable([reply('m', [change('p', 'pending'), change('x', 'cancelled')])], () => true), undefined)
})

test('moves one change to a new state', () => {
  const message = reply('m', [change('a'), change('b')])
  assert.deepEqual(withChangeState(message, 'b', 'undone').changes?.map((c) => c.state), ['applied', 'undone'])
  assert.equal(withChangeState(message, 'zz', 'undone'), message)
})

test('lists confirmations still waiting', () => {
  assert.deepEqual(pendingChanges([reply('m1', [change('a', 'pending')]), reply('m2', [change('b')])]), [{ messageId: 'm1', changeId: 'a' }])
})

test('keeps the last exchanges open and folds the rest', () => {
  const messages = [user('u1'), reply('r1'), user('u2'), reply('r2'), user('u3'), reply('r3')]
  assert.equal(openFrom(messages, 2), 2)
  assert.equal(openFrom(messages, 3), 0)
  assert.equal(openFrom(messages, 5), 0)
  assert.equal(openFrom([], 2), 0)
})

test('a pending confirmation keeps its exchange open', () => {
  const messages = [user('u1'), reply('r1', [change('del', 'pending')]), user('u2'), reply('r2'), user('u3'), reply('r3')]
  assert.equal(openFrom(messages, 1), 0)
})

test('an update the Delegate posted on its own is an exchange of its own', () => {
  const update = (id: string): DelegateMessage => ({ ...reply(id), update: true })
  const messages = [user('u1'), reply('r1'), update('n1'), update('n2')]
  assert.equal(openFrom(messages, 2), 2)
  assert.equal(openFrom(messages, 3), 0)
})

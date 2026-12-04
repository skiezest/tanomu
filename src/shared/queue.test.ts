import { test } from 'node:test'
import assert from 'node:assert/strict'
import { canDeliver, editQueued, mergeQueued, queueStatus, queuedPrompt, takeQueued, type QueuedMessage } from './queue'

const message = (id: string, text = id): QueuedMessage => ({ id, text, createdAt: '2026-11-17T00:00:00Z' })

test('a queue goes once the turn is over', () => {
  for (const state of ['done', 'waiting', 'error', 'idle'] as const) assert.equal(canDeliver({ state }, [message('a')]), true, state)
})

test('a queue waits while the agent works', () => {
  assert.equal(canDeliver({ state: 'running' }, [message('a')]), false)
  assert.equal(canDeliver({ state: 'queued' }, [message('a')]), false)
})

test('stopping the agent holds the queue', () => {
  assert.equal(canDeliver({ state: 'stopped' }, [message('a')]), false)
})

test('a pending permission or a message being edited holds the queue', () => {
  assert.equal(canDeliver({ state: 'done', permission: { id: 'p', tool: 'Bash', summary: 'ls' } }, [message('a')]), false)
  assert.equal(canDeliver({ state: 'done' }, [message('a'), message('b')], 'b'), false)
  assert.equal(canDeliver({ state: 'done' }, [message('a')], 'other'), true)
})

test('an empty queue has nothing to deliver', () => {
  assert.equal(canDeliver({ state: 'done' }, []), false)
  assert.equal(canDeliver({ state: 'done' }, undefined), false)
})

test('queued messages reach the agent in order, as written', () => {
  assert.equal(queuedPrompt([message('a', ' first '), message('b', ''), message('c', 'second')]), 'first\n\nsecond')
})

test('Send now takes one message out and keeps the order of the rest', () => {
  const { taken, rest } = takeQueued([message('a'), message('b'), message('c')], 'b')
  assert.equal(taken?.id, 'b')
  assert.deepEqual(rest.map((m) => m.id), ['a', 'c'])
})

test('Send now without a message named takes the first', () => {
  const { taken, rest } = takeQueued([message('a'), message('b')])
  assert.equal(taken?.id, 'a')
  assert.deepEqual(rest.map((m) => m.id), ['b'])
})

test('taking a message that is not there leaves the queue whole', () => {
  const { taken, rest } = takeQueued([message('a')], 'gone')
  assert.equal(taken, undefined)
  assert.deepEqual(rest.map((m) => m.id), ['a'])
})

test('several queued messages travel as one turn, files and links in order', () => {
  const file = (id: string) => ({ id, name: id, mime: 'text/plain', size: 1, url: `file:///${id}`, kind: 'file' as const, createdAt: '2026-11-17T00:00:00Z' })
  const link = { service: 'linear' as const, url: 'https://linear.app/x/issue/ENG-1', title: 'ENG-1', attachments: [], text: 'ENG-1' }
  const merged = mergeQueued([
    { ...message('a', 'one'), attachments: [file('f1')] },
    { ...message('b', 'two'), attachments: [file('f2')], links: [link] },
  ])
  assert.equal(merged.text, 'one\n\ntwo')
  assert.deepEqual(merged.attachments.map((a) => a.id), ['f1', 'f2'])
  assert.equal(merged.links.length, 1)
})

test('editing changes the text in place; clearing it removes the message', () => {
  const queue = [message('a', 'first'), message('b', 'second')]
  assert.deepEqual(editQueued(queue, 'b', ' changed ').map((m) => m.text), ['first', 'changed'])
  assert.deepEqual(editQueued(queue, 'a', '  ').map((m) => m.id), ['b'])
})

test('clearing the text of a message with files keeps it for its files', () => {
  const withFile: QueuedMessage = { ...message('a'), attachments: [{ id: 'f', name: 'f', mime: 'text/plain', size: 1, url: 'file:///f', kind: 'file', createdAt: '2026-11-17T00:00:00Z' }] }
  assert.equal(editQueued([withFile], 'a', '').length, 1)
})

test('the line over a queue says what it waits for', () => {
  assert.equal(queueStatus({ state: 'running' }), 'working')
  assert.equal(queueStatus({ state: 'queued' }), 'working')
  assert.equal(queueStatus({ state: 'stopped' }), 'stopped')
  assert.equal(queueStatus({ state: 'done' }), 'ready')
  assert.equal(queueStatus({ state: 'waiting' }), 'ready')
})

test('a permission prompt holds the queue until you answer, running or not', () => {
  const permission = { id: 'p', tool: 'Bash', input: {} } as never
  assert.equal(queueStatus({ state: 'waiting', permission }), 'asking')
  assert.equal(queueStatus({ state: 'running', permission }), 'asking')
})

import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { ThreadEntry } from '@shared/types'
import { isOwnMessage, lastOwnMessageId } from './ownMessages'

const at = '2026-11-17T12:00:00.000Z'
const yours = (id: string): ThreadEntry => ({ kind: 'message', id, createdAt: at, author: 'user', text: 'Ship it' })
const relayed = (id: string): ThreadEntry => ({ kind: 'message', id, createdAt: at, author: 'user', via: 'delegate', text: 'From the Delegate' })
const agent = (id: string): ThreadEntry => ({ kind: 'message', id, createdAt: at, author: 'agent', text: 'On it' })
const event = (id: string): ThreadEntry => ({ kind: 'event', id, createdAt: at, text: 'Started' })

test('only what you wrote yourself counts as yours', () => {
  assert.equal(isOwnMessage(yours('a')), true)
  assert.equal(isOwnMessage(relayed('b')), false)
  assert.equal(isOwnMessage(agent('c')), false)
  assert.equal(isOwnMessage(event('d')), false)
})

test('the latest of your messages is found past the agent and the Delegate', () => {
  assert.equal(lastOwnMessageId([yours('a'), agent('b'), yours('c'), relayed('d'), agent('e')]), 'c')
})

test('a thread without your messages has none', () => {
  assert.equal(lastOwnMessageId([]), undefined)
  assert.equal(lastOwnMessageId([agent('a'), relayed('b')]), undefined)
})

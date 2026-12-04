import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readInboxCollapsed } from './inboxCollapsed'

const holding = (value: string | null) => ({ getItem: () => value })

test('the list is open until you fold it', () => {
  assert.equal(readInboxCollapsed(holding(null)), false)
  assert.equal(readInboxCollapsed(undefined), false)
})

test('a folded list stays folded', () => {
  assert.equal(readInboxCollapsed(holding('true')), true)
  assert.equal(readInboxCollapsed(holding('false')), false)
})

test('storage that throws leaves the list open', () => {
  assert.equal(
    readInboxCollapsed({
      getItem: () => {
        throw new Error('blocked')
      },
    }),
    false,
  )
})

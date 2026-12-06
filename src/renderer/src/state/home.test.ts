import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BOARD_ENABLED, DELEGATE_ENABLED } from '@shared/product'
import { homeView, needsBoard, shownView } from './home'

test('Tanomu opens on the board, or on the mind maps while the board is off', () => {
  assert.deepEqual(homeView(), BOARD_ENABLED ? { kind: 'board' } : { kind: 'maps' })
})

test('the board, tasks, reviews, agents, the guide and the board settings pages need the board', () => {
  assert.equal(needsBoard({ kind: 'board' }), true)
  assert.equal(needsBoard({ kind: 'task', taskId: 't' }), true)
  assert.equal(needsBoard({ kind: 'review', taskId: 't' }), true)
  assert.equal(needsBoard({ kind: 'agents' }), true)
  assert.equal(needsBoard({ kind: 'guide' }), true)
  assert.equal(needsBoard({ kind: 'settings', section: 'statuses' }), true)
  for (const section of ['agents', 'integrations', 'devices'] as const) assert.equal(needsBoard({ kind: 'settings', section }), true, section)
  // The Delegate runs on one of the Claude accounts, so their page stays while it is on.
  assert.equal(needsBoard({ kind: 'settings', section: 'accounts' }), !DELEGATE_ENABLED)
  assert.equal(needsBoard({ kind: 'settings' }), false)
  assert.equal(needsBoard({ kind: 'settings', section: 'general' }), false)
  assert.equal(needsBoard({ kind: 'maps', mapId: 'm' }), false)
})

test('a view that needs the board shows home while it is off; Settings stays in Settings', () => {
  const maps = { kind: 'maps', mapId: 'm' } as const
  assert.equal(shownView(maps), maps)
  assert.deepEqual(shownView({ kind: 'task', taskId: 't' }), BOARD_ENABLED ? { kind: 'task', taskId: 't' } : { kind: 'maps' })
  assert.deepEqual(shownView({ kind: 'settings', section: 'statuses' }), BOARD_ENABLED ? { kind: 'settings', section: 'statuses' } : { kind: 'settings' })
})

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { effortMenu, effortOfRow, effortRowValue, effortRows } from './effort-menu'

test('the levels are plain menu rows: an Effort group, the default marked, values apart from models', () => {
  const menu = effortMenu('claude', 'claude-opus-5-5', { models: [] }, 'low', undefined)!
  const rows = effortRows(menu)
  assert.deepEqual(rows.map((row) => row.label), ['Low', 'Medium', 'High', 'Extra high', 'Max'])
  assert.deepEqual(rows.map((row) => row.section), ['Effort', undefined, undefined, undefined, undefined])
  // Without a pick of its own it runs at High, so High says so, not the picked Low.
  assert.deepEqual(rows.filter((row) => row.hint).map((row) => [row.label, row.hint]), [['High', 'Default']])
  assert.ok(rows.every((row) => row.description))
  assert.equal(menu.level, 'low')
})

test('a row value reads back as its level, and a model id is never taken for one', () => {
  assert.equal(effortOfRow(effortRowValue('xhigh')), 'xhigh')
  assert.equal(effortOfRow('claude-opus-5-5'), undefined)
  assert.equal(effortOfRow('high'), undefined)
  assert.equal(effortOfRow('effort:turbo'), undefined)
})

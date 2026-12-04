import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseSidebarLayout } from './sidebarLayout'

test('falls back to an open default sidebar', () => {
  assert.deepEqual(parseSidebarLayout(null), { open: true, width: 212 })
  assert.deepEqual(parseSidebarLayout('not json'), { open: true, width: 212 })
})

test('keeps a remembered collapsed sidebar and its width', () => {
  assert.deepEqual(parseSidebarLayout('{"open":false,"width":260}'), { open: false, width: 260 })
})

test('clamps a width outside the allowed range', () => {
  assert.equal(parseSidebarLayout('{"open":true,"width":40}').width, 180)
  assert.equal(parseSidebarLayout('{"open":true,"width":900}').width, 320)
  assert.equal(parseSidebarLayout('{"open":true,"width":"wide"}').width, 212)
})

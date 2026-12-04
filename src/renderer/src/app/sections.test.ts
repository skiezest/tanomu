import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sectionOf } from './sections'

test('a task and its review light the Board segment', () => {
  assert.equal(sectionOf({ kind: 'board' }), 'board')
  assert.equal(sectionOf({ kind: 'task', taskId: 't1' }), 'board')
  assert.equal(sectionOf({ kind: 'review', taskId: 't1' }), 'board')
})

test('maps light their own segment, whatever the map', () => {
  assert.equal(sectionOf({ kind: 'maps', mapId: 'm1', path: 'index.md' }), 'maps')
})

test('the Agents view has no segment: it opens with G A, Go › Agents and the palette', () => {
  assert.equal(sectionOf({ kind: 'agents' }), undefined)
  assert.equal(sectionOf({ kind: 'agents', filter: 'input' }), undefined)
})

test('settings and the guide light no segment', () => {
  assert.equal(sectionOf({ kind: 'settings' }), undefined)
  assert.equal(sectionOf({ kind: 'guide' }), undefined)
})

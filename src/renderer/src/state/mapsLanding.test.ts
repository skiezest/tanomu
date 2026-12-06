import { test } from 'node:test'
import assert from 'node:assert/strict'
import { landOnMaps } from './mapsLanding'

const maps = [{ id: 'first' }, { id: 'second' }]

test('Maps opens the first map in the list', () => {
  assert.deepEqual(landOnMaps({ kind: 'maps' }, maps), { kind: 'maps', mapId: 'first' })
})

test('a named map opens as asked', () => {
  const view = { kind: 'maps' as const, mapId: 'second', path: 'a.md' }
  assert.equal(landOnMaps(view, maps, { kind: 'maps', mapId: 'first' }), view)
})

test('coming back to the maps returns to the map and note you left', () => {
  assert.deepEqual(landOnMaps({ kind: 'maps' }, maps, { kind: 'maps', mapId: 'second', path: 'b.md' }), { kind: 'maps', mapId: 'second', path: 'b.md' })
})

test('a map since deleted falls back to the first', () => {
  assert.deepEqual(landOnMaps({ kind: 'maps' }, maps, { kind: 'maps', mapId: 'gone' }), { kind: 'maps', mapId: 'first' })
  assert.deepEqual(landOnMaps({ kind: 'maps' }, maps, { kind: 'board' }), { kind: 'maps', mapId: 'first' })
})

test('the list of all maps keeps the map open behind it', () => {
  assert.deepEqual(landOnMaps({ kind: 'maps', allMaps: true }, maps, { kind: 'maps', mapId: 'second' }), { kind: 'maps', mapId: 'second', allMaps: true })
  assert.deepEqual(landOnMaps({ kind: 'maps', allMaps: true }, maps), { kind: 'maps', mapId: 'first', allMaps: true })
})

test('a project without maps stays on the empty maps', () => {
  assert.deepEqual(landOnMaps({ kind: 'maps' }, []), { kind: 'maps' })
})

test('an eval opens as asked, not on a map', () => {
  const view = { kind: 'maps' as const, evalId: 'compare' }
  assert.equal(landOnMaps(view, maps, { kind: 'maps', mapId: 'second' }), view)
})

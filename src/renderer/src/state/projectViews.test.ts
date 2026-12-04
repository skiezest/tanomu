import assert from 'node:assert/strict'
import { test } from 'node:test'
import { moveBy, moveTo, projectInitials, rememberView, viewOnEntering } from './projectViews'
import { homeView } from './home'

const workspace = { projects: [{ id: 'a', maps: [{ id: 'm' }] }, { id: 'b', maps: [] }], tasks: [{ id: 't1' }] }

test('a project opens where you left it', () => {
  const views = rememberView({}, 'a', { kind: 'task', taskId: 't1' })
  assert.deepEqual(viewOnEntering(views, 'a', workspace), { kind: 'task', taskId: 't1' })
})

test('a project you have not visited opens on its home view', () => {
  assert.deepEqual(viewOnEntering({}, 'b', workspace), homeView())
})

test('a remembered task or map that was deleted falls back to the home view', () => {
  const views = { a: { kind: 'task' as const, taskId: 'gone' }, b: { kind: 'maps' as const, mapId: 'gone' } }
  assert.deepEqual(viewOnEntering(views, 'a', workspace), homeView())
  assert.deepEqual(viewOnEntering(views, 'b', workspace), homeView())
})

test('dropping a project on another takes its place', () => {
  assert.deepEqual(moveTo(['a', 'b', 'c'], 'a', 'c'), ['b', 'c', 'a'])
  assert.deepEqual(moveTo(['a', 'b', 'c'], 'c', 'a'), ['c', 'a', 'b'])
  assert.deepEqual(moveTo(['a', 'b'], 'a', 'missing'), ['a', 'b'])
})

test('⌘⌥↑ and ⌘⌥↓ move a project one place, and stop at either end', () => {
  assert.deepEqual(moveBy(['a', 'b', 'c'], 'b', -1), ['b', 'a', 'c'])
  assert.deepEqual(moveBy(['a', 'b', 'c'], 'b', 1), ['a', 'c', 'b'])
  const order = ['a', 'b', 'c']
  assert.equal(moveBy(order, 'a', -1), order)
  assert.equal(moveBy(order, 'c', 1), order)
  assert.equal(moveBy(order, 'missing', 1), order)
})

test('tiles show two letters: initials of two words, or the start of one', () => {
  assert.equal(projectInitials('Scop'), 'Sc')
  // Initials are both capitals, so "Kettle iOS" and "Kettle Web" read alike in the rail.
  assert.equal(projectInitials('Kettle iOS'), 'KI')
  assert.equal(projectInitials('Kettle Web'), 'KW')
  assert.equal(projectInitials('oak-apple-monorepo'), 'OA')
  assert.equal(projectInitials('X'), 'X')
  assert.equal(projectInitials('  '), '?')
})

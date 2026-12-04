import { test } from 'node:test'
import assert from 'node:assert/strict'
import { treeLayout } from '../../src/renderer/src/features/maps/graph/treeLayout'
import { ENTRY, NOTES, completions, graphOf, linksOf, mentionsOf, withLine } from './notes'

const LINKED = 'Without a connection, see [[offline-sync]]'
const tree = (notes: Record<string, string>) => {
  const { nodes, links } = graphOf(notes)
  return treeLayout(nodes, links, [ENTRY])
}

test('every link in the demo map points at a note in it', () => {
  for (const [name, body] of Object.entries(NOTES)) for (const target of linksOf(body)) assert.ok(target in NOTES, `${name} links to ${target}`)
})

test('offline-sync starts on its own and joins the tree under architecture once linked', () => {
  assert.equal(tree(NOTES).parent.get('offline-sync'), undefined)
  assert.equal(tree(withLine(NOTES, 'architecture', LINKED)).parent.get('offline-sync'), 'architecture')
})

test('linking it adds no column, so the tree keeps its zoom', () => {
  const depth = (notes: Record<string, string>) => Math.max(...[...tree(notes).positions.values()].map((p) => p.x)) - Math.min(...[...tree(notes).positions.values()].map((p) => p.x))
  assert.equal(depth(withLine(NOTES, 'architecture', LINKED)), depth(NOTES))
})

test('a line still being typed adds no link', () => {
  const half = withLine(NOTES, 'architecture', 'Without a connection, see [[off')
  assert.equal(graphOf(half).links.length, graphOf(NOTES).links.length)
})

test('[[ offers the other notes, narrowed by what follows it', () => {
  assert.deepEqual(completions(NOTES, 'architecture', 'see [[off'), { query: 'off', names: ['offline-sync'] })
  assert.ok(!completions(NOTES, 'architecture', 'see [[')!.names.includes('architecture'))
  assert.equal(completions(NOTES, 'architecture', 'see [[offline-sync]]'), null)
  assert.equal(completions(NOTES, 'architecture', 'no link here'), null)
})

test('Linked mentions list the note that links here, with its line as plain text', () => {
  assert.deepEqual(mentionsOf(NOTES, 'offline-sync'), [])
  assert.deepEqual(mentionsOf(withLine(NOTES, 'architecture', LINKED), 'offline-sync'), [{ note: 'architecture', line: 'Without a connection, see offline-sync' }])
})

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ghostId } from '../links'
import type { GraphInput } from './engine'
import { withProposed } from './proposed'

const same = (id: string) => id

const INPUT: GraphInput & { roots: string[] } = {
  nodes: [
    { id: 'index.md', label: 'index' },
    { id: 'release.md', label: 'Release' },
  ],
  links: [{ source: 'index.md', target: 'release.md', kind: 'link' }],
  roots: ['index.md'],
}

const GHOSTS = {
  from: 'index.md',
  notes: [
    { path: 'accessibility.md', title: 'Accessibility' },
    { path: 'localization.md', title: 'Localization' },
  ],
}

test('proposed notes hang off the anchor as dashed outlines', () => {
  const out = withProposed(INPUT, GHOSTS, same, 'index.md')
  assert.deepEqual(
    out.nodes.filter((n) => n.proposed),
    [
      { id: 'accessibility.md', label: 'accessibility', proposed: true },
      { id: 'localization.md', label: 'localization', proposed: true },
    ],
  )
  assert.deepEqual(out.links.slice(1), [
    { source: 'index.md', target: 'accessibility.md', kind: 'link' },
    { source: 'index.md', target: 'localization.md', kind: 'link' },
  ])
  assert.deepEqual(out.roots, ['index.md'])
})

test('an unresolved link to a proposed note becomes a link to it, and notes that exist stay themselves', () => {
  const input: GraphInput = {
    nodes: [...INPUT.nodes, { id: ghostId('accessibility'), label: 'Accessibility', ghost: true }, { id: 'localization.md', label: 'Localization' }],
    links: [...INPUT.links, { source: 'index.md', target: ghostId('accessibility'), kind: 'link' }],
  }
  const out = withProposed(input, GHOSTS, same, 'index.md')
  assert.deepEqual(out.nodes.map((n) => [n.id, !!n.proposed]), [
    ['index.md', false],
    ['release.md', false],
    ['localization.md', false],
    ['accessibility.md', true],
  ])
  assert.equal(out.links.filter((l) => l.target === 'accessibility.md').length, 1)
})

test('ids are scoped in the project graph, and nothing changes without a proposal', () => {
  const prefix = (id: string) => `map\u0001${id}`
  const input: GraphInput = { nodes: [{ id: prefix('index.md'), label: 'index' }], links: [] }
  const out = withProposed(input, { notes: [GHOSTS.notes[0]] }, prefix, prefix('index.md'))
  assert.deepEqual(out.links, [{ source: prefix('index.md'), target: prefix('accessibility.md'), kind: 'link' }])
  assert.equal(withProposed(INPUT, undefined, same, 'index.md'), INPUT)
})

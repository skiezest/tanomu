import assert from 'node:assert/strict'
import { test } from 'node:test'
import { STAGGER_MS, arrivals, twins } from './arrivals'

const shapes = (...ids: string[]) => ids.map((id) => ({ id }))
const before = (...ids: string[]) => new Map(shapes(...ids).map((n) => [n.id, n]))

test('notes the Delegate adds to a map grow in one after another', () => {
  assert.deepEqual(arrivals(before('index.md', 'a.md'), shapes('index.md', 'a.md', 'b.md', 'c.md', 'd.md')), { swap: false, stagger: STAGGER_MS })
})

test('a proposed note being written counts as arriving, and an undo is no swap', () => {
  const previous = new Map([
    ['index.md', { id: 'index.md' }],
    ['b.md', { id: 'b.md', proposed: true }],
  ])
  assert.equal(arrivals(previous, shapes('index.md', 'b.md')).swap, false)
  assert.equal(arrivals(before('index.md', 'a.md', 'b.md'), shapes('index.md', 'a.md')).swap, false)
})

test('another map is a new picture, even when it shares an index.md', () => {
  const other = shapes('index.md', 'x.md', 'y.md', 'z.md')
  assert.equal(arrivals(before('index.md', 'a.md', 'b.md', 'c.md'), other).swap, true)
})

test('many notes at once all start growing within about a second', () => {
  const many = shapes(...Array.from({ length: 41 }, (_, i) => `n${i}.md`))
  const { swap, stagger } = arrivals(before('n0.md'), many)
  assert.equal(swap, false)
  assert.equal(Math.round(stagger * 39), 1000)
})

test('a note undone while the index still links to it is the same dot, now an unresolved link', () => {
  const previous = [
    { id: 'index.md', label: 'index' },
    { id: 'app-store-review.md', label: 'app-store-review' },
  ]
  const next = [
    { id: 'index.md', label: 'index' },
    { id: '\u0000ghost:app-store-review', label: 'App-Store-Review', ghost: true },
  ]
  assert.deepEqual([...twins(previous, next)], [['\u0000ghost:app-store-review', 'app-store-review.md']])
  assert.deepEqual([...twins(next, previous)], [['app-store-review.md', '\u0000ghost:app-store-review']])
})

test('notes of the same kind and name are not twins', () => {
  assert.equal(twins([{ id: 'a/notes.md', label: 'notes' }], [{ id: 'b/notes.md', label: 'notes' }]).size, 0)
})

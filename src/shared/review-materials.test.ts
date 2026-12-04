import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseMaterial, withMaterial, type ReviewMaterial } from './review-materials'

test('a diff needs both ends, distinct, and real ref names', () => {
  assert.deepEqual(parseMaterial({ kind: 'diff', title: ' PR #1809 only ', base: 'origin/staging', head: 'alex/ios-1809' }), {
    ok: true,
    value: { kind: 'diff', title: 'PR #1809 only', note: undefined, base: 'origin/staging', head: 'alex/ios-1809' },
  })
  assert.equal(parseMaterial({ kind: 'diff', title: 'x', base: 'main' }).ok, false)
  assert.equal(parseMaterial({ kind: 'diff', title: 'x', base: 'main', head: 'main' }).ok, false)
  assert.equal(parseMaterial({ kind: 'diff', title: 'x', base: '--output=/tmp/x', head: 'main' }).ok, false)
  assert.equal(parseMaterial({ kind: 'diff', title: 'x', base: 'a..b', head: 'main' }).ok, false)
  assert.equal(parseMaterial({ kind: 'diff', title: 'x', base: 'HEAD~2', head: 'HEAD' }).ok, true)
  assert.equal(parseMaterial({ kind: 'diff', title: ' ', base: 'a', head: 'b' }).ok, false)
})

test('links must be http(s); files need a path', () => {
  assert.equal(parseMaterial({ kind: 'link', title: 'Doc', url: 'javascript:alert(1)' }).ok, false)
  assert.equal(parseMaterial({ kind: 'link', title: 'Doc', url: 'https://example.com/a' }).ok, true)
  assert.equal(parseMaterial({ kind: 'file', title: 'Report' }).ok, false)
})

test('adding a material with the same title replaces it', () => {
  const make = (id: string, title: string): ReviewMaterial => ({ id, title, createdAt: '2026-01-01', kind: 'link', url: 'https://a.b' })
  const list = withMaterial(withMaterial(undefined, make('1', 'PR #1')), make('2', 'PR #2'))
  assert.deepEqual(withMaterial(list, make('3', 'pr #1')).map((m) => m.id), ['2', '3'])
})

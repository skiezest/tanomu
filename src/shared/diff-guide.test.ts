import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mergeGuide, parseGuide } from './diff-guide'

test('a guide keeps what it can draw and defaults the rest', () => {
  const parsed = parseGuide({
    files: [{ path: 'a.swift', summary: 'Adds the copy table', weight: 'key' }, { path: 'b.swift', summary: 'Renames', weight: 'huge' }],
    notes: [{ path: 'a.swift', line: 4, endLine: 2, text: 'Why an enum', kind: 'nope' }],
  })
  assert.ok(parsed.ok)
  assert.equal(parsed.ok && parsed.value.files[1].weight, undefined)
  assert.deepEqual(parsed.ok && parsed.value.notes[0], { path: 'a.swift', line: 4, side: 'new', kind: 'explain', text: 'Why an enum' })
})

test('a note without a line is refused with its index', () => {
  const parsed = parseGuide({ notes: [{ path: 'a.swift', line: 3, text: 'ok' }, { path: 'a.swift', text: 'no line' }] })
  assert.equal(parsed.ok, false)
  assert.match(!parsed.ok ? parsed.problem : '', /notes\[1\]/)
})

test('a later guide replaces the files and notes it covers and keeps the rest', () => {
  const first = { files: [{ path: 'a', summary: 'A' }, { path: 'b', summary: 'B' }], notes: [{ path: 'a', line: 1, side: 'new' as const, kind: 'why' as const, text: 'old' }, { path: 'b', line: 2, side: 'new' as const, kind: 'why' as const, text: 'keep' }], createdAt: '1' }
  const merged = mergeGuide(first, { files: [{ path: 'a', summary: 'A2' }], notes: [{ path: 'a', line: 5, side: 'new', kind: 'risk', text: 'new' }], createdAt: '2' })
  assert.deepEqual(merged.files.map((f) => f.summary), ['B', 'A2'])
  assert.deepEqual(merged.notes.map((n) => n.text), ['keep', 'new'])
})

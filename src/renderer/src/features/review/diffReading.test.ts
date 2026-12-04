import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { ChangedFile, DiffHunk } from '@shared/review'
import { fileGroups, viewedState } from './viewed'
import { changedSpans, hunkWordSpans, markSpan } from './wordDiff'

const file = (path: string, extra: Partial<ChangedFile> = {}): ChangedFile => ({
  path,
  status: 'modified',
  additions: 1,
  deletions: 1,
  binary: false,
  large: false,
  generated: false,
  signature: 's1',
  ...extra,
})

test('a renamed identifier is the changed span, snapped to the whole word', () => {
  const spans = changedSpans('  const total = count + 1', '  const total = amount + 1')
  assert.deepEqual(spans, { old: { start: 16, end: 21 }, new: { start: 16, end: 22 } })
})

test('lines with nothing in common but indentation get no emphasis', () => {
  assert.equal(changedSpans('    return a', '    throw b()'), undefined)
})

test('an appended argument marks only the insertion on the new side', () => {
  const spans = changedSpans('call(a)', 'call(a, b)')
  assert.ok(spans)
  assert.equal(spans.old.start, spans.old.end)
  assert.equal('call(a, b)'.slice(spans.new.start, spans.new.end), ', b')
})

test('only paired deletions and additions get spans', () => {
  const hunk: DiffHunk = {
    oldStart: 1,
    oldLines: 2,
    newStart: 1,
    newLines: 3,
    lines: [
      { kind: 'context', oldNo: 1, newNo: 1, text: 'keep' },
      { kind: 'del', oldNo: 2, text: 'let size = 10' },
      { kind: 'add', newNo: 2, text: 'let size = 12' },
      { kind: 'add', newNo: 3, text: 'let extra = true' },
    ],
  }
  const spans = hunkWordSpans(hunk)
  assert.equal(spans.size, 2)
  assert.deepEqual(spans.get(hunk.lines[2]), { start: 11, end: 13 })
  assert.equal(spans.has(hunk.lines[3]), false)
})

test('marking cuts tokens at the span edges and keeps their kinds', () => {
  const marked = markSpan(
    [
      { kind: 'keyword', text: 'let' },
      { kind: 'plain', text: ' size = ' },
      { kind: 'number', text: '12' },
    ],
    { start: 4, end: 8 },
  )
  assert.deepEqual(marked, [
    { kind: 'keyword', text: 'let', changed: undefined },
    { kind: 'plain', text: ' ', changed: undefined },
    { kind: 'plain', text: 'size', changed: true },
    { kind: 'plain', text: ' = ', changed: undefined },
    { kind: 'number', text: '12', changed: undefined },
  ])
})

test('a file viewed at an older signature reads as changed since viewed', () => {
  const viewed = { 'a.ts': 's1', 'b.ts': 's0' }
  assert.equal(viewedState(file('a.ts'), viewed), 'viewed')
  assert.equal(viewedState(file('b.ts'), viewed), 'changed')
  assert.equal(viewedState(file('c.ts'), viewed), 'unviewed')
})

test('groups list the kinds present, then file types by count', () => {
  const groups = fileGroups([
    file('src/a.ts'),
    file('src/b.ts'),
    file('src/a.test.ts'),
    file('README.md'),
    file('App/RulesTests/RuleTests.swift'),
    file('old.ts', { status: 'deleted' }),
  ])
  assert.deepEqual(
    groups.map((g) => [g.label, g.paths.length]),
    [
      ['Deleted files', 1],
      ['Tests', 2],
      ['Docs', 1],
      ['.ts', 4],
      ['.md', 1],
      ['.swift', 1],
    ],
  )
})

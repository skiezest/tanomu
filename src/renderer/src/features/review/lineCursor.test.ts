import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { FileDiff } from '@shared/review'
import { cursorRange, extendCursor, firstChangeRun, lineRows, rowOf, stepCursor, switchSide, type LineCursor } from './lineCursor'

/** a.ts: context 1, line 2 replaced, line 3 added, context 4; then a second hunk far below. */
const a: FileDiff = {
  path: 'a.ts',
  status: 'modified',
  binary: false,
  hunks: [
    {
      oldStart: 1,
      oldLines: 3,
      newStart: 1,
      newLines: 4,
      lines: [
        { kind: 'context', oldNo: 1, newNo: 1, text: 'one' },
        { kind: 'del', oldNo: 2, text: 'two' },
        { kind: 'add', newNo: 2, text: 'TWO' },
        { kind: 'add', newNo: 3, text: 'three' },
        { kind: 'context', oldNo: 3, newNo: 4, text: 'four' },
      ],
    },
    { oldStart: 40, oldLines: 0, newStart: 41, newLines: 1, lines: [{ kind: 'add', newNo: 41, text: 'far' }] },
  ],
}
const b: FileDiff = { path: 'b.ts', status: 'added', binary: false, hunks: [{ oldStart: 0, oldLines: 0, newStart: 1, newLines: 1, lines: [{ kind: 'add', newNo: 1, text: 'b' }] }] }

const at = (path: string, side: 'old' | 'new', no: number, anchor = no): LineCursor => ({ path, side, no, anchor })
const show = (c: LineCursor | undefined) => c && `${c.path}:${c.side}${c.anchor === c.no ? c.no : `${c.anchor}-${c.no}`}`

test('unified: every line is a stop, in reading order, across files; folded and unloaded files are skipped', () => {
  const rows = lineRows([{ path: 'a.ts', diff: a }, { path: 'folded.ts', diff: b, folded: true }, { path: 'later.ts' }, { path: 'b.ts', diff: b }], 'unified')
  assert.deepEqual(
    rows.map((r) => `${r.path}#${r.hunk} ${r.spots.map((s) => `${s.side}${s.no}`).join('|')}${r.changed ? '*' : ''}`),
    ['a.ts#0 new1', 'a.ts#0 old2*', 'a.ts#0 new2*', 'a.ts#0 new3*', 'a.ts#0 new4', 'a.ts#1 new41*', 'b.ts#0 new1*'],
  )

  let cursor: LineCursor | undefined = at('a.ts', 'new', 1)
  const path: string[] = []
  for (let i = 0; i < 7; i++) {
    cursor = stepCursor(rows, cursor!, 1)
    path.push(show(cursor)!)
  }
  assert.deepEqual(path, ['a.ts:old2', 'a.ts:new2', 'a.ts:new3', 'a.ts:new4', 'a.ts:new41', 'b.ts:new1', 'b.ts:new1'], 'stays on the last line')
  assert.equal(show(stepCursor(rows, at('a.ts', 'new', 1), -1)), 'a.ts:new1', 'stays on the first line')
  assert.equal(stepCursor(rows, at('a.ts', 'new', 99), 1), undefined, 'a line that is gone has no next')
  assert.equal(show(stepCursor(rows, at('a.ts', 'new', 3, 2), 1)), 'a.ts:new4', 'a plain step drops the range')
})

test('shift grows the range on its own side, and stops at a gap between hunks or the end of the file', () => {
  const rows = lineRows([{ path: 'a.ts', diff: a }, { path: 'b.ts', diff: b }], 'unified')
  let cursor = at('a.ts', 'new', 1)
  cursor = extendCursor(rows, cursor, 1)!
  assert.equal(show(cursor), 'a.ts:new1-2', 'skips the deleted line between')
  cursor = extendCursor(rows, extendCursor(rows, cursor, 1)!, 1)!
  assert.equal(show(cursor), 'a.ts:new1-4')
  assert.equal(show(extendCursor(rows, cursor, 1)), 'a.ts:new1-4', 'line 41 is past a gap')
  assert.equal(show(extendCursor(rows, at('a.ts', 'new', 41), 1)), 'a.ts:new41', 'b.ts is another file')
  assert.equal(show(extendCursor(rows, cursor, -1)), 'a.ts:new1-3', 'and shrinks back')
  assert.deepEqual(cursorRange(at('a.ts', 'new', 2, 4)), { side: 'new', startLine: 2, endLine: 4 })
  assert.equal(show(extendCursor(rows, at('a.ts', 'old', 2), 1)), 'a.ts:old2', 'the old side has no line 3 here')
})

test('split: a context row is one stop, a changed row has both sides, and ←/→ cross between them', () => {
  const rows = lineRows([{ path: 'a.ts', diff: a }], 'split')
  assert.deepEqual(
    rows.map((r) => r.spots.map((s) => `${s.side}${s.no}`).join('|')),
    ['new1', 'old2|new2', 'new3', 'new4', 'new41'],
  )
  assert.equal(show(stepCursor(rows, at('a.ts', 'new', 1), 1)), 'a.ts:new2', 'lands on the new side')
  assert.equal(show(stepCursor(rows, at('a.ts', 'old', 2), 1)), 'a.ts:new3', 'no old line on the next row: the new one')
  assert.equal(show(switchSide(rows, at('a.ts', 'new', 2), 'old')), 'a.ts:old2')
  assert.equal(show(switchSide(rows, at('a.ts', 'new', 3), 'old')), 'a.ts:new3', 'nothing on the left of an added line')
  assert.equal(rowOf(rows, at('a.ts', 'old', 2)), 1)
})

test('with no focused line, c comments on the first run of changed lines', () => {
  assert.deepEqual(firstChangeRun(a.hunks[0].lines), { side: 'new', startLine: 2, endLine: 3 })
  assert.deepEqual(firstChangeRun([{ kind: 'del', oldNo: 7, text: 'x' }, { kind: 'del', oldNo: 8, text: 'y' }]), { side: 'old', startLine: 7, endLine: 8 })
  assert.equal(firstChangeRun([{ kind: 'context', oldNo: 1, newNo: 1, text: 'x' }]), undefined)
})

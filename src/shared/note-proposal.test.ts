import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applyEdits, diffStats, foldDiff, lineDiff, resolveProposal } from './note-proposal'

test('applies edits in order; each find must be unique', () => {
  assert.deepEqual(applyEdits('a b c', [{ find: 'b', replace: 'B' }, { find: 'B c', replace: 'X' }]), { ok: true, content: 'a X' })
  assert.equal(applyEdits('a a', [{ find: 'a', replace: 'b' }]).ok, false)
  assert.equal(applyEdits('abc', [{ find: 'z', replace: 'b' }]).ok, false)
  assert.equal(applyEdits('abc', [{ find: '', replace: 'b' }]).ok, false)
})

test('resolves a proposal against the note as it is now', () => {
  const proposal = { before: 'one\ntwo\n', after: 'one\n2\n', edits: [{ find: 'two', replace: '2' }] }
  assert.deepEqual(resolveProposal('one\ntwo\n', proposal), { ok: true, content: 'one\n2\n' })
  // Changed elsewhere since: the edit still applies.
  assert.deepEqual(resolveProposal('zero\none\ntwo\n', proposal), { ok: true, content: 'zero\none\n2\n' })
  // Already accepted somewhere else.
  assert.deepEqual(resolveProposal('one\n2\n', proposal), { ok: true, content: 'one\n2\n' })
  // Whole-note proposals conflict when the note moved on.
  assert.equal(resolveProposal('changed\n', { before: 'x\n', after: 'y\n' }).ok, false)
  // A new note.
  assert.deepEqual(resolveProposal(undefined, { before: '', after: '# New\n' }), { ok: true, content: '# New\n' })
})

test('diffs lines and folds unchanged runs', () => {
  const before = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].join('\n')
  const after = ['a', 'b', 'c', 'D', 'e', 'f', 'g', 'h'].join('\n')
  const lines = lineDiff(before, after)
  assert.deepEqual(
    lines.filter((l) => l.op !== 'same'),
    [
      { op: 'del', text: 'd' },
      { op: 'add', text: 'D' },
      { op: 'add', text: 'h' },
    ],
  )
  assert.deepEqual(diffStats(lines), { added: 2, removed: 1 })
  const rows = foldDiff(lines, 1)
  assert.deepEqual(rows[0], { op: 'skip', count: 2 })
  assert.deepEqual(rows.slice(1, 4).map((r) => r.op), ['same', 'del', 'add'])
})

test('a new note is all additions', () => {
  assert.deepEqual(lineDiff('', 'x\ny\n'), [
    { op: 'add', text: 'x' },
    { op: 'add', text: 'y' },
  ])
})

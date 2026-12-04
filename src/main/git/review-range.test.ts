import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { reviewChanges, reviewFileDiff } from './review'

const run = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()

function commit(cwd: string, file: string, text = file) {
  writeFileSync(join(cwd, file), `${text}\n`)
  run(cwd, 'add', file)
  run(cwd, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', file)
}

/** A stack of two PRs on staging: pr-1 adds a.txt, pr-2 (on top of pr-1) adds b.txt. The checkout sits on pr-2 with an uncommitted edit. */
function stack() {
  const cwd = mkdtempSync(join(tmpdir(), 'scop-range-'))
  run(cwd, 'init', '-q', '-b', 'staging')
  commit(cwd, 'root')
  run(cwd, 'checkout', '-qb', 'pr-1')
  commit(cwd, 'a.txt')
  run(cwd, 'checkout', '-qb', 'pr-2')
  commit(cwd, 'b.txt')
  writeFileSync(join(cwd, 'b.txt'), 'edited, not committed\n')
  writeFileSync(join(cwd, 'untracked.txt'), 'new\n')
  return cwd
}

test('a range shows only what its head adds over its base, without the working tree', async () => {
  const cwd = stack()
  try {
    const top = await reviewChanges({ taskId: 't', path: cwd, base: 'pr-1', head: 'pr-2' })
    assert.deepEqual(top.files.map((f) => f.path), ['b.txt'])
    assert.equal(top.mergeBase, run(cwd, 'rev-parse', 'pr-1'))
    const diff = await reviewFileDiff({ taskId: 't', path: cwd, base: 'pr-1', head: 'pr-2' }, top.mergeBase, top.files[0])
    const added = diff.hunks.flatMap((h) => h.lines).filter((l) => l.kind === 'add').map((l) => l.text)
    assert.deepEqual(added, ['b.txt'])

    const bottom = await reviewChanges({ taskId: 't', path: cwd, base: 'staging', head: 'pr-1' })
    assert.deepEqual(bottom.files.map((f) => f.path), ['a.txt'])

    const whole = await reviewChanges({ taskId: 't', path: cwd, base: 'staging' })
    assert.deepEqual(whole.files.map((f) => f.path), ['a.txt', 'b.txt', 'untracked.txt'])
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})

test('a range with a missing ref says which', async () => {
  const cwd = stack()
  try {
    await assert.rejects(reviewChanges({ taskId: 't', path: cwd, base: 'staging', head: 'pr-9' }), /"pr-9"/)
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})

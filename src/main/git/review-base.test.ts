import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { baseForReview } from './review'

const run = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()

function commit(cwd: string, file: string) {
  writeFileSync(join(cwd, file), file)
  run(cwd, 'add', file)
  run(cwd, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', file)
}

/** main is stale; staging moved on 30 commits; the task branched from staging and added one commit. */
function repo() {
  const cwd = mkdtempSync(join(tmpdir(), 'scop-base-'))
  run(cwd, 'init', '-q', '-b', 'main')
  commit(cwd, 'root')
  run(cwd, 'checkout', '-qb', 'staging')
  for (let i = 0; i < 30; i++) commit(cwd, `other-${i}`)
  run(cwd, 'checkout', '-qb', 'task')
  commit(cwd, 'mine')
  return cwd
}

test('diffs against where the task really branched, not a stale recorded base', async () => {
  const cwd = repo()
  try {
    const base = await baseForReview({ taskId: 't', path: cwd, base: 'main' })
    assert.equal(base, run(cwd, 'rev-parse', 'staging'))
    assert.equal(run(cwd, 'diff', '--name-only', base), 'mine')
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})

test('keeps the recorded base when it is the nearest', async () => {
  const cwd = repo()
  try {
    assert.equal(await baseForReview({ taskId: 't', path: cwd, base: 'staging' }), run(cwd, 'rev-parse', 'staging'))
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})

test('a trunk that already merged the task is not a base', async () => {
  const cwd = repo()
  try {
    run(cwd, 'branch', '-f', 'develop', 'task')
    assert.equal(await baseForReview({ taskId: 't', path: cwd, base: 'staging' }), run(cwd, 'rev-parse', 'staging'))
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})

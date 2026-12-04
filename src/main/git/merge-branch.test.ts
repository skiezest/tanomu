import assert from 'node:assert/strict'
import { test } from 'node:test'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gitHandlers } from './index'

const sh = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()

/** A repo on main with a task worktree one commit ahead. */
function setup() {
  const repo = mkdtempSync(join(tmpdir(), 'scop-merge-'))
  sh(repo, 'init', '-q', '-b', 'main')
  sh(repo, 'config', 'user.email', 'test@example.com')
  sh(repo, 'config', 'user.name', 'Test')
  writeFileSync(join(repo, 'a.txt'), 'one\n')
  sh(repo, 'add', '.')
  sh(repo, 'commit', '-qm', 'init')
  const wt = `${repo}-wt`
  sh(repo, 'worktree', 'add', '-q', '-b', 'task', wt)
  writeFileSync(join(wt, 'b.txt'), 'b\n')
  sh(wt, 'add', '.')
  sh(wt, 'commit', '-qm', 'task work')
  return { repo, wt }
}

test('merges the task branch into the folder that has the base checked out', async () => {
  const { repo, wt } = setup()
  await gitHandlers.mergeBranch(repo, 'task', 'main', wt)
  assert.match(sh(repo, 'log', '--oneline', '-1'), /Merge branch 'task'/)
})

test('uncommitted edits on main to files the branch doesn’t touch ride along untouched', async () => {
  const { repo, wt } = setup()
  writeFileSync(join(repo, 'a.txt'), 'notes in progress\n')
  assert.equal(await gitHandlers.mergeBranch(repo, 'task', 'main', wt), true)
  assert.match(sh(repo, 'log', '--oneline', '-1'), /Merge branch 'task'/)
  assert.equal(sh(repo, 'status', '--porcelain', '--untracked-files=no'), 'M a.txt')
})

test('refuses, changing nothing, when main has uncommitted edits to a file the branch changes', async () => {
  const { repo, wt } = setup()
  writeFileSync(join(wt, 'a.txt'), 'task\n')
  sh(wt, 'commit', '-qam', 'task edits a')
  writeFileSync(join(repo, 'a.txt'), 'dirty\n')
  await assert.rejects(gitHandlers.mergeBranch(repo, 'task', 'main', wt), /uncommitted changes on main to files task also changes \(a\.txt\)/)
  assert.match(sh(repo, 'log', '--oneline', '-1'), /init/)
})

test('refuses when main has staged changes, which stop git’s merge outright', async () => {
  const { repo, wt } = setup()
  writeFileSync(join(repo, 'a.txt'), 'staged\n')
  sh(repo, 'add', 'a.txt')
  await assert.rejects(gitHandlers.mergeBranch(repo, 'task', 'main', wt), /staged changes on main/)
  assert.match(sh(repo, 'log', '--oneline', '-1'), /init/)
})

test('refuses when the task’s worktree has uncommitted changes', async () => {
  const { repo, wt } = setup()
  writeFileSync(join(wt, 'b.txt'), 'dirty\n')
  await assert.rejects(gitHandlers.mergeBranch(repo, 'task', 'main', wt), /task’s worktree has uncommitted/)
})

test('a conflict is aborted and names the file', async () => {
  const { repo, wt } = setup()
  writeFileSync(join(wt, 'a.txt'), 'theirs\n')
  sh(wt, 'commit', '-qam', 'theirs')
  writeFileSync(join(repo, 'a.txt'), 'ours\n')
  sh(repo, 'commit', '-qam', 'ours')
  await assert.rejects(gitHandlers.mergeBranch(repo, 'task', 'main', wt), /conflicts: a\.txt\. Nothing was merged/)
  assert.equal(sh(repo, 'status', '--porcelain'), '')
})

test('a base checked out nowhere is fast-forwarded', async () => {
  const { repo, wt } = setup()
  sh(repo, 'checkout', '-q', '--detach')
  await gitHandlers.mergeBranch(repo, 'task', 'main', wt)
  assert.equal(sh(repo, 'rev-parse', 'main'), sh(repo, 'rev-parse', 'task'))
})

test('a branch with no commits of its own has nothing to merge', async () => {
  const { repo } = setup()
  const empty = `${repo}-empty`
  sh(repo, 'worktree', 'add', '-q', '-b', 'empty', empty)
  assert.equal(await gitHandlers.mergeBranch(repo, 'empty', 'main', empty), false)
  assert.match(sh(repo, 'log', '--oneline', '-1'), /init/)
})

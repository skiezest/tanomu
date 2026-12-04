import assert from 'node:assert/strict'
import { test } from 'node:test'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runWorktreeSetup } from './run-setup'

const sh = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()

/** A repo on main and a fresh task worktree, the way Scop leaves them before setup. */
function setup() {
  const repo = realpathSync(mkdtempSync(join(tmpdir(), 'scop-setup-')))
  sh(repo, 'init', '-q', '-b', 'main')
  sh(repo, 'config', 'user.email', 'test@example.com')
  sh(repo, 'config', 'user.name', 'Test')
  writeFileSync(join(repo, 'a.txt'), 'one\n')
  sh(repo, 'add', '.')
  sh(repo, 'commit', '-qm', 'init')
  const path = `${repo}-wt`
  sh(repo, 'worktree', 'add', '-q', '-b', 'scop/t-1', path)
  return { repo, worktree: { path, branch: 'scop/t-1', base: 'main' }, taskKey: 'T-1' }
}

test('runs in the new worktree, with the main checkout and the task in its environment', async () => {
  const { repo, worktree, taskKey } = setup()
  const result = await runWorktreeSetup({ command: 'printf "%s|%s|%s|%s" "$(pwd -P)" "$SCOP_REPO" "$SCOP_BRANCH" "$SCOP_TASK" > setup.txt', repo, worktree, taskKey })
  assert.equal(result.ok, true)
  assert.equal(readFileSync(join(worktree.path, 'setup.txt'), 'utf8'), `${worktree.path}|${repo}|scop/t-1|T-1`)
})

test('reports a failing command with its exit code and output, without throwing', async () => {
  const { repo, worktree, taskKey } = setup()
  const result = await runWorktreeSetup({ command: 'echo installing; echo "missing lockfile" >&2; exit 3', repo, worktree, taskKey })
  assert.equal(result.ok, false)
  assert.equal(result.exitCode, 3)
  assert.match(result.output, /installing\n.*missing lockfile/s)
})

test('a command that waits for input fails instead of hanging', async () => {
  const { repo, worktree, taskKey } = setup()
  const result = await runWorktreeSetup({ command: 'read answer', repo, worktree, taskKey })
  assert.equal(result.ok, false)
})

test('stops a command that runs past the timeout', async () => {
  const { repo, worktree, taskKey } = setup()
  const result = await runWorktreeSetup({ command: 'sleep 30', repo, worktree, taskKey }, 300)
  assert.equal(result.ok, false)
  assert.equal(result.timedOut, true)
  assert.ok(result.durationMs < 5000)
})

test('doesn’t wait on a process the command leaves running in the background', async () => {
  const { repo, worktree, taskKey } = setup()
  const result = await runWorktreeSetup({ command: 'sleep 3 & echo started', repo, worktree, taskKey }, 10_000)
  assert.equal(result.ok, true)
  assert.match(result.output, /started/)
  assert.ok(result.durationMs < 2500)
})

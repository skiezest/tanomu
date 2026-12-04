import assert from 'node:assert/strict'
import { test } from 'node:test'
import { commandLabel, outputTail, setupEnv, setupNote, setupRecord } from './worktree-setup'

test('gives the command the main checkout, the worktree and the task', () => {
  const env = setupEnv('/Users/alex/scop', { command: 'npm ci', repo: '/Users/alex/scop', worktree: { path: '/wt/scp-13', branch: 'scop/scp-13', base: 'main' }, taskKey: 'SCP-13' })
  assert.deepEqual(env, { SCOP_REPO: '/Users/alex/scop', SCOP_WORKTREE: '/wt/scp-13', SCOP_BRANCH: 'scop/scp-13', SCOP_BASE: 'main', SCOP_TASK: 'SCP-13' })
})

test('keeps the last lines of output, without colours or progress frames', () => {
  const printed = 'one\n\x1b[32mtwo\x1b[0m\n[==  ] 40%\r[====] 100%\r\n\n  three  \n'
  assert.equal(outputTail(printed), 'one\ntwo\n[====] 100%\n  three')
  assert.equal(outputTail('a\nb\nc\nd', 2), 'c\nd')
})

test('records only the command when setup worked', () => {
  assert.deepEqual(setupRecord('npm ci', { ok: true, exitCode: 0, output: 'added 812 packages', durationMs: 9000 }), { command: 'npm ci', ok: true })
})

test('records why setup failed and how its output ended', () => {
  assert.deepEqual(setupRecord('npm ci', { ok: false, exitCode: 1, output: 'npm ERR! missing lockfile\n', durationMs: 300 }), {
    command: 'npm ci',
    ok: false,
    reason: 'exit 1',
    output: 'npm ERR! missing lockfile',
  })
  assert.equal(setupRecord('pod install', { ok: false, timedOut: true, signal: 'SIGTERM', output: '', durationMs: 900_000 }).reason, 'timed out after 15m')
  assert.equal(setupRecord('x', { ok: false, signal: 'SIGKILL', output: '', durationMs: 1 }).reason, 'stopped by SIGKILL')
  assert.equal(setupRecord('x', { ok: false, output: 'spawn /bin/zsh ENOENT', durationMs: 0 }).reason, 'couldn’t run')
})

test('shows a long or multi-line command as one short line', () => {
  assert.equal(commandLabel('npm install'), 'npm install')
  assert.equal(commandLabel('npm install\ncp "$SCOP_REPO/.env" .env'), 'npm install …')
  assert.equal(commandLabel('ln -s "$SCOP_REPO/node_modules" node_modules', 20), 'ln -s "$SCOP_REPO/n…')
})

test('tells the agent what setup did, or that it must set the folder up itself', () => {
  const ok = setupNote({ command: 'ln -s "$SCOP_REPO/node_modules" node_modules', ok: true })
  assert.match(ok, /ln -s "\$SCOP_REPO\/node_modules" node_modules/)
  assert.match(ok, /Don't repeat/)

  const failed = setupNote({ command: 'npm ci', ok: false, reason: 'exit 1', output: 'npm ERR! ```weird``` output' })
  assert.match(failed, /failed \(exit 1\)/)
  assert.match(failed, /Set it up yourself/)
  // Output with its own fence stays inside a longer one.
  assert.match(failed, /````\nnpm ERR! ```weird``` output\n````/)
})

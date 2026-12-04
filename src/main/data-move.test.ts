import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { claudeProjectDir } from '../shared/sessions'
import { MOVE_RECORD, lockOwner, moveDataFolder, moveFolderWithLink, replacePaths } from './data-move'

function sandbox() {
  // realpath: /var is a link to /private/var on macOS, and git reports real paths.
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'tanomu-move-')))
  const support = join(root, 'Application Support')
  mkdirSync(support)
  return { root, from: join(support, 'Scop'), to: join(support, 'Tanomu') }
}

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()

test('moves the data folder, leaves a link behind and rewrites the paths it holds to itself', () => {
  const { root, from, to } = sandbox()
  mkdirSync(join(from, 'attachments', 'task1'), { recursive: true })
  writeFileSync(join(from, 'attachments', 'task1', 'shot.png'), 'png')
  writeFileSync(
    join(from, 'workspace.json'),
    JSON.stringify({
      tasks: [{ worktree: `${from}/worktrees/app/scop-x`, note: `see ${from}/attachments/task1/shot.png`, other: `${from} Dev/keep` }],
      byPath: { [`${from}/worktrees/app/scop-x`]: 1 },
    }),
  )
  writeFileSync(join(from, 'agent-runs.json'), '[\n  {\n    "cwd": "/elsewhere"\n  }\n]\n')

  const result = moveDataFolder({ from, to, alive: () => false })
  assert.equal(result.kind, 'moved')
  assert.ok(lstatSync(from).isSymbolicLink())
  assert.equal(readlinkSync(from), to)
  assert.equal(readFileSync(join(from, 'attachments', 'task1', 'shot.png'), 'utf8'), 'png', 'the old path still resolves')

  const workspace = JSON.parse(readFileSync(join(to, 'workspace.json'), 'utf8'))
  assert.equal(workspace.tasks[0].worktree, `${to}/worktrees/app/scop-x`)
  assert.equal(workspace.tasks[0].note, `see ${to}/attachments/task1/shot.png`)
  assert.equal(workspace.tasks[0].other, `${from} Dev/keep`, 'a sibling folder whose name starts the same is left alone')
  assert.deepEqual(Object.keys(workspace.byPath), [`${to}/worktrees/app/scop-x`])
  assert.equal(readFileSync(join(to, 'agent-runs.json'), 'utf8'), '[\n  {\n    "cwd": "/elsewhere"\n  }\n]\n', 'files without the old path are untouched')
  assert.deepEqual(result.kind === 'moved' && result.rewritten, ['workspace.json'])
  assert.ok(existsSync(join(to, MOVE_RECORD)))
  assert.ok(root)
})

test('is idempotent: a second launch finds the link and does nothing', () => {
  const { from, to } = sandbox()
  mkdirSync(from)
  writeFileSync(join(from, 'workspace.json'), '{}')
  assert.equal(moveDataFolder({ from, to, alive: () => false }).kind, 'moved')
  assert.deepEqual(moveDataFolder({ from, to, alive: () => false }), { kind: 'nothing', reason: 'already moved' })
})

test('never merges into a new folder that already exists, and does nothing without an old one', () => {
  const { from, to } = sandbox()
  assert.deepEqual(moveDataFolder({ from, to }), { kind: 'nothing', reason: 'no old folder' })
  mkdirSync(from)
  mkdirSync(to)
  writeFileSync(join(from, 'workspace.json'), '{"old":true}')
  assert.deepEqual(moveDataFolder({ from, to }), { kind: 'nothing', reason: 'new folder exists' })
  assert.equal(readFileSync(join(from, 'workspace.json'), 'utf8'), '{"old":true}')
})

test('waits while the old app still holds the folder, but not for a stale lock', () => {
  const { from, to } = sandbox()
  mkdirSync(from)
  symlinkSync('MacBook.local-4242', join(from, 'SingletonLock'))
  assert.equal(lockOwner(from), 4242)
  assert.deepEqual(moveDataFolder({ from, to, alive: (pid) => pid === 4242 }), { kind: 'busy', pid: 4242 })
  assert.ok(!existsSync(to))
  assert.equal(moveDataFolder({ from, to, alive: () => false }).kind, 'moved')
})

test('repairs git worktrees that lived inside the folder, so their repo finds them at the new path', () => {
  const { root, from, to } = sandbox()
  const repo = join(root, 'repo')
  mkdirSync(repo)
  git(repo, 'init', '-q', '-b', 'main')
  git(repo, '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '--allow-empty', '-m', 'start')
  const worktree = join(from, 'worktrees', 'repo', 'scop-x')
  mkdirSync(join(from, 'worktrees', 'repo'), { recursive: true })
  git(repo, 'worktree', 'add', '-q', '-b', 'scop/x', worktree)

  const result = moveDataFolder({ from, to, alive: () => false })
  assert.equal(result.kind === 'moved' && result.repaired.length, 1)
  const moved = join(to, 'worktrees', 'repo', 'scop-x')
  assert.ok(git(repo, 'worktree', 'list', '--porcelain').includes(`worktree ${moved}\n`))
  assert.equal(git(moved, 'rev-parse', '--abbrev-ref', 'HEAD'), 'scop/x')
})

test('gives Claude session folders under the old path a twin under the new one', () => {
  const { root, from, to } = sandbox()
  mkdirSync(join(from, 'delegate'), { recursive: true })
  mkdirSync(`${from} Dev`)
  const projects = join(root, 'projects')
  const oldRun = claudeProjectDir(join(from, 'worktrees', 'app', 'scop-x'))
  const unrelated = claudeProjectDir(`${from} Dev/delegate`)
  for (const name of [claudeProjectDir(join(from, 'delegate')), oldRun, unrelated]) mkdirSync(join(projects, name), { recursive: true })
  writeFileSync(join(projects, oldRun, 'abc.jsonl'), '{}\n')

  const result = moveDataFolder({ from, to, claudeProjects: [projects], alive: () => false })
  assert.equal(result.kind === 'moved' && result.sessions.length, 2)
  const twin = join(projects, claudeProjectDir(join(to, 'worktrees', 'app', 'scop-x')))
  assert.equal(readFileSync(join(twin, 'abc.jsonl'), 'utf8'), '{}\n')
  assert.ok(existsSync(join(projects, claudeProjectDir(join(to, 'delegate')))))
  assert.ok(!existsSync(join(projects, claudeProjectDir(`${to} Dev/delegate`))))
})

test('moves the logs folder once, with a link for the build that still writes there', () => {
  const { root } = sandbox()
  const from = join(root, 'Logs', 'Scop')
  const to = join(root, 'Logs', 'Tanomu')
  mkdirSync(from, { recursive: true })
  writeFileSync(join(from, 'install.log'), 'a\n')
  assert.equal(moveFolderWithLink(from, to), true)
  assert.equal(readFileSync(join(from, 'install.log'), 'utf8'), 'a\n')
  assert.equal(moveFolderWithLink(from, to), false)
})

test('replaces whole path segments only', () => {
  assert.deepEqual(replacePaths(['/A/Scop', '/A/Scop/x', '/A/Scopy/x', 1, null], '/A/Scop', '/A/Tanomu'), ['/A/Tanomu', '/A/Tanomu/x', '/A/Scopy/x', 1, null])
})

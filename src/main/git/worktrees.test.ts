import assert from 'node:assert/strict'
import { test } from 'node:test'
import { branchSlug, parseWorktreeList } from './worktrees'

test('parses porcelain worktree lists, including detached ones', () => {
  const porcelain = [
    'worktree /Users/alex/Habits',
    'HEAD 1f2e3d4c',
    'branch refs/heads/main',
    '',
    'worktree /Users/alex/Library/Application Support/Tanomu/worktrees/Habits/scop-HAB-12',
    'HEAD 9a8b7c6d',
    'branch refs/heads/scop/HAB-12',
    '',
    'worktree /tmp/bisect',
    'HEAD 0000aaaa',
    'detached',
    '',
  ].join('\n')
  assert.deepEqual(parseWorktreeList(porcelain), [
    { path: '/Users/alex/Habits', branch: 'main' },
    { path: '/Users/alex/Library/Application Support/Tanomu/worktrees/Habits/scop-HAB-12', branch: 'scop/HAB-12' },
    { path: '/tmp/bisect', branch: 'HEAD' },
  ])
})

test('turns branch names into folder names', () => {
  assert.equal(branchSlug('scop/HAB-12 skip button'), 'scop-HAB-12-skip-button')
})

import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { TaskPullRequest } from './pull-requests'
import type { Project, Task, ThreadEntry } from './types'
import { blockersBrief, listKeys, makesCycle, mergeState, openBlockers, releasable, unlinkDeleted, type LinkBoard } from './blockers'

const project = (patch: Partial<Project> = {}): Project => ({
  id: 'p',
  key: 'SCP',
  name: 'Tanomu',
  color: 'mono',
  statuses: [
    { id: 'inbox', name: 'Inbox', category: 'backlog', color: 'gray' },
    { id: 'working', name: 'Working', category: 'active', color: 'yellow' },
    { id: 'review', name: 'Review', category: 'review', color: 'yellow' },
    { id: 'done', name: 'Done', category: 'done', color: 'green' },
    { id: 'canceled', name: 'Canceled', category: 'canceled', color: 'gray' },
  ],
  labels: [],
  maps: [],
  taskCounter: 9,
  createdAt: '2026-11-17T00:00:00.000Z',
  ...patch,
})

const worktree = (n: number) => ({ path: `/wt/scp-${n}`, branch: `scop/scp-${n}`, base: 'main' })

const task = (n: number, statusId: string, patch: Partial<Task> = {}): Task => ({
  id: `t${n}`,
  projectId: 'p',
  number: n,
  title: `Task ${n}`,
  description: '',
  statusId,
  priority: 0,
  labelIds: [],
  kind: 'code',
  attachments: [],
  mapIds: [],
  workspace: { worktree: worktree(n) },
  agent: { state: 'idle' },
  thread: [],
  rank: n,
  createdAt: '2026-11-17T00:00:00.000Z',
  updatedAt: '2026-11-17T00:00:00.000Z',
  ...patch,
})

const pr = (n: number, state: TaskPullRequest['state']): TaskPullRequest => ({
  number: n,
  url: `https://github.com/o/r/pull/${n}`,
  title: 'PR',
  state,
  headRefName: `scop/scp-${n}`,
  trackedSince: '2026-11-17T00:00:00.000Z',
})

const board = (tasks: Task[], patch: Partial<LinkBoard> = {}): LinkBoard => ({ tasks, projects: [project()], watchingPrs: true, ...patch })

test('a blocker that is still being worked on holds the task, named by its column', () => {
  assert.deepEqual(mergeState(task(1, 'working'), project(), true), { merged: false, waitingOn: 'Working' })
  assert.deepEqual(mergeState(task(1, 'review'), project(), true), { merged: false, waitingOn: 'Review' })
})

test('done with no pull request of its own counts as merged', () => {
  assert.equal(mergeState(task(1, 'done', { workspace: {} }), project(), true).merged, true)
  assert.equal(mergeState(task(1, 'done'), project(), true).merged, true)
})

test('done with its own PR still open waits for the PR to merge, while Tanomu watches PRs', () => {
  const blocker = task(1, 'done', { pr: pr(1, 'OPEN') })
  assert.deepEqual(mergeState(blocker, project(), true), { merged: false, waitingOn: 'PR #1 open' })
  // Nothing watches it, so nothing would ever see it merge: Done is enough.
  assert.equal(mergeState(blocker, project(), false).merged, true)
})

test('a merged PR clears the blocker wherever its card is', () => {
  assert.equal(mergeState(task(1, 'review', { pr: pr(1, 'MERGED') }), project(), true).merged, true)
})

test('someone else’s PR the task only worked on is not its merge', () => {
  const other = { ...pr(7, 'MERGED'), headRefName: 'feature/other' }
  assert.equal(mergeState(task(1, 'review', { pr: other }), project(), true).merged, false)
})

test('when approving merges, reaching Done is the merge', () => {
  const merging = project({ onApprove: { action: 'merge-branch' } })
  assert.equal(mergeState(task(1, 'done', { pr: pr(1, 'OPEN') }), merging, true).merged, true)
})

test('a canceled blocker or a closed PR never merges', () => {
  assert.deepEqual(mergeState(task(1, 'canceled'), project(), true), { merged: false, waitingOn: 'Canceled' })
  assert.deepEqual(mergeState(task(1, 'done', { pr: pr(1, 'CLOSED') }), project(), true), { merged: false, waitingOn: 'PR #1 closed' })
})

test('only the blockers still open hold a task, and deleted ones are ignored', () => {
  const tasks = [task(1, 'done'), task(2, 'review'), task(3, 'inbox', { blockedBy: ['t1', 't2', 'gone'] })]
  assert.deepEqual(
    openBlockers(tasks[2], board(tasks)).map((b) => b.key),
    ['SCP-2'],
  )
})

test('a held task is released once its last blocker merges, not before', () => {
  const held = task(3, 'inbox', { blockedBy: ['t1', 't2'], startWhenUnblocked: true })
  const parked = task(4, 'inbox', { blockedBy: ['t1'] })
  assert.deepEqual(releasable(board([task(1, 'done'), task(2, 'review'), held, parked])), [])
  assert.deepEqual(
    releasable(board([task(1, 'done'), task(2, 'done'), held, parked])).map((t) => t.id),
    ['t3'],
  )
})

test('a held task you moved to Done or Canceled is not started when its blocker merges', () => {
  const canceled = task(3, 'canceled', { blockedBy: ['t1'], startWhenUnblocked: true })
  assert.deepEqual(releasable(board([task(1, 'done'), canceled])), [])
})

test('links that would close a loop are caught, through other tasks too', () => {
  const tasks = [task(1, 'inbox'), task(2, 'inbox', { blockedBy: ['t1'] }), task(3, 'inbox', { blockedBy: ['t2'] })]
  assert.equal(makesCycle('t1', ['t3'], tasks), true)
  assert.equal(makesCycle('t1', ['t1'], tasks), true)
  assert.equal(makesCycle('t3', ['t1'], tasks), false)
})

test('the agent is told what it builds on and how to get it', () => {
  const tasks = [task(1, 'done', { title: 'Add the stats API' }), task(2, 'inbox', { blockedBy: ['t1'] })]
  const brief = blockersBrief(tasks[1], board(tasks))!
  assert.match(brief, /SCP-1 “Add the stats API”: merged/)
  assert.match(brief, /bring it up to date with `main`/)

  const early = blockersBrief(tasks[1], board([task(1, 'review', { title: 'Add the stats API' }), tasks[1]]))!
  assert.match(early, /not merged yet \(Review\)/)
  assert.match(early, /started this task before all of them were merged/)
  assert.equal(blockersBrief(task(5, 'inbox'), board([])), undefined)
})

test('deleting a blocker unlinks it, and a task held only by it stops being held', () => {
  const note = (text: string): ThreadEntry => ({ kind: 'event', id: 'e', createdAt: '', text })
  const left = [task(2, 'working'), task(3, 'inbox', { blockedBy: ['t1'], startWhenUnblocked: true }), task(4, 'inbox', { blockedBy: ['t1', 't2'], startWhenUnblocked: true })]
  const [, alone, both] = unlinkDeleted(board(left), new Map([['t1', 'SCP-1']]), note)
  assert.equal(alone.blockedBy, undefined)
  assert.equal(alone.startWhenUnblocked, undefined)
  assert.match((alone.thread[0] as { text: string }).text, /SCP-1 was deleted, so this task no longer waits\. Start it/)
  // Still held by SCP-2.
  assert.deepEqual(both.blockedBy, ['t2'])
  assert.equal(both.startWhenUnblocked, true)
})

test('keys read as a list', () => {
  assert.equal(listKeys(['SCP-1']), 'SCP-1')
  assert.equal(listKeys(['SCP-1', 'SCP-2', 'SCP-3']), 'SCP-1, SCP-2 and SCP-3')
})

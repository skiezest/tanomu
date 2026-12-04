import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Project, Status, Task, ThreadEntry, Workspace } from '@shared/types'
import { hasLegacyBoard, migrateBoards, scopSkipsReview } from './migrate'

const at = '2026-11-10T12:00:00.000Z'

const legacy: Status[] = [
  { id: 'b', name: 'Backlog', category: 'backlog', color: 'gray' },
  { id: 't', name: 'Todo', category: 'todo', color: 'gray' },
  { id: 'a', name: 'In Progress', category: 'active', color: 'yellow' },
  { id: 'i', name: 'Needs Input', category: 'input', color: 'orange' },
  { id: 'r', name: 'In Review', category: 'review', color: 'mono' },
  { id: 'd', name: 'Done', category: 'done', color: 'green' },
  { id: 'c', name: 'Canceled', category: 'canceled', color: 'gray' },
]

const project = (id: string, statuses: Status[]) => ({ id, statuses }) as Project
const moved = (from: string, to: string): ThreadEntry => ({ kind: 'status', id: `${from}-${to}`, createdAt: at, from, to, by: 'agent' })
const task = (id: string, projectId: string, statusId: string, thread: ThreadEntry[] = []) => ({ id, projectId, statusId, thread }) as Task
const workspace = (projects: Project[], tasks: Task[]) => ({ projects, tasks }) as Workspace

test('renames the legacy board and keeps ids, colours and order', () => {
  const { projects } = migrateBoards(workspace([project('p', legacy)], []))
  assert.deepEqual(
    projects[0].statuses.map((s) => [s.id, s.name, s.category, s.color]),
    [
      ['b', 'Inbox', 'backlog', 'gray'],
      ['a', 'Working', 'active', 'yellow'],
      ['i', 'Needs you', 'input', 'orange'],
      ['r', 'Review', 'review', 'mono'],
      ['d', 'Done', 'done', 'green'],
      ['c', 'Canceled', 'canceled', 'gray'],
    ],
  )
})

test('moves Todo tasks, and status moves in their threads, into the Inbox', () => {
  const tasks = [task('t1', 'p', 't', [moved('b', 't')]), task('t2', 'p', 'a', [moved('t', 'a')]), task('t3', 'p', 'r')]
  const result = migrateBoards(workspace([project('p', legacy)], tasks))
  assert.deepEqual(
    result.tasks.map((t) => t.statusId),
    ['b', 'a', 'r'],
  )
  assert.deepEqual(result.tasks[0].thread, [], 'a move from Backlog to Todo now goes nowhere')
  assert.deepEqual(result.tasks[1].thread, [{ ...moved('t', 'a'), from: 'b' }])
  assert.equal(result.tasks[2], tasks[2], 'untouched tasks keep their identity')
})

test('recognises the legacy board in any order', () => {
  assert.ok(hasLegacyBoard(project('p', [...legacy].reverse())))
})

test('leaves customised boards alone', () => {
  const renamed = legacy.map((s) => (s.id === 't' ? { ...s, name: 'Up next' } : s))
  const extra = [...legacy, { id: 'x', name: 'QA', category: 'review', color: 'pink' } satisfies Status]
  const ws = workspace([project('p1', renamed), project('p2', extra)], [task('t1', 'p1', 't'), task('t2', 'p2', 't')])
  assert.equal(migrateBoards(ws), ws)
})

test('only migrates the projects that need it', () => {
  const custom = legacy.filter((s) => s.id !== 'c')
  const result = migrateBoards(workspace([project('old', legacy), project('custom', custom)], [task('t1', 'old', 't'), task('t2', 'custom', 't')]))
  assert.equal(result.projects[1].statuses, custom)
  assert.deepEqual(
    result.tasks.map((t) => t.statusId),
    ['b', 't'],
  )
})

test('is idempotent', () => {
  const once = migrateBoards(workspace([project('p', legacy)], [task('t1', 'p', 't')]))
  assert.equal(migrateBoards(once), once)
})

test('Scop’s own project starts skipping review once; a choice made since is kept', () => {
  const scop = (onApprove?: Project['onApprove'], key = 'SCP', repoPath = '/Users/me/scop') => ({ id: key, key, repoPath, statuses: [], onApprove }) as unknown as Project
  const { projects } = scopSkipsReview(workspace([scop({ action: 'merge-branch' }), scop({ action: 'merge-branch' }, 'OPA', '/Users/me/opal'), scop({ action: 'ready' }, 'SCP', '/x/scop')], []))
  assert.deepEqual(projects.map((p) => p.onApprove), [{ action: 'merge-branch', skipReview: true }, { action: 'merge-branch' }, { action: 'ready' }])

  const turnedOff = workspace([scop({ action: 'merge-branch', skipReview: false })], [])
  assert.equal(scopSkipsReview(turnedOff), turnedOff)
  const elsewhere = workspace([scop({ action: 'merge-branch' }, 'SCP', '/Users/me/scope')], [])
  assert.equal(scopSkipsReview(elsewhere), elsewhere)
})

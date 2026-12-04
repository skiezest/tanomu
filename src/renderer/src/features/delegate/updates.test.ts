import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { DelegateMessage, Project, Task, ThreadEntry } from '@shared/types'
import { plainUpdates } from '@shared/delegate-updates'
import { currentMilestones, detectUpdates, followedTasks, mergeUpdates, stillStanding, updatesByProject } from './updates'

const project = {
  id: 'p1',
  key: 'OPA',
  statuses: [
    { id: 'inbox', name: 'Inbox', category: 'backlog', color: 'gray' },
    { id: 'working', name: 'Working', category: 'active', color: 'yellow' },
    { id: 'input', name: 'Needs you', category: 'input', color: 'orange' },
    { id: 'review', name: 'Review', category: 'review', color: 'mono' },
    { id: 'done', name: 'Done', category: 'done', color: 'green' },
  ],
} as Project

const says = (id: string, text: string): ThreadEntry => ({ kind: 'message', id, createdAt: '2026-11-12T12:00:00.000Z', author: 'agent', text })

function task(id: string, statusId: string, agent: Partial<Task['agent']> = {}, thread: ThreadEntry[] = []): Task {
  return { id, projectId: 'p1', number: Number(id.replace(/\D/g, '')) || 1, title: `Task ${id}`, statusId, thread, agent: { state: 'done', ...agent } } as Task
}

const everything = () => true

test('a task reaching review, a question or a failure is an update; going back to work is not', () => {
  const before = currentMilestones([task('t3', 'working', { state: 'running' }), task('t4', 'working', { state: 'running' }), task('t5', 'working', { state: 'running' })], [project])
  const { updates } = detectUpdates(
    before,
    [
      task('t3', 'review', { runId: 'r1' }, [says('m1', 'Added the paywall.')]),
      task('t4', 'input', {}, [says('m2', 'Monthly or yearly first?')]),
      task('t5', 'working', { state: 'error', runId: 'r2' }),
    ],
    [project],
    everything,
  )
  assert.deepEqual(
    updates.map((u) => [u.key, u.kind, u.detail]),
    [
      ['OPA-3', 'review', 'Added the paywall.'],
      ['OPA-4', 'question', 'Monthly or yearly first?'],
      ['OPA-5', 'failed', undefined],
    ],
  )
})

test('the same milestone is told once, and a new one on the same task is told again', () => {
  const asked = task('t4', 'input', {}, [says('m1', 'Which color?')])
  const first = detectUpdates(new Map(), [asked], [project], everything)
  assert.equal(first.updates.length, 1)
  assert.equal(detectUpdates(first.milestones, [asked], [project], everything).updates.length, 0)
  const askedAgain = task('t4', 'input', {}, [says('m1', 'Which color?'), { kind: 'message', id: 'u1', createdAt: '', author: 'user', text: 'Red' }, says('m2', 'Which shade?')])
  assert.deepEqual(detectUpdates(first.milestones, [askedAgain], [project], everything).updates.map((u) => u.detail), ['Which shade?'])
})

test('a permission request comes before the column, and a running agent in review is not done yet', () => {
  const permission = { id: 'p1', tool: 'Bash', summary: 'npm publish' }
  const { updates } = detectUpdates(new Map(), [task('t1', 'working', { state: 'waiting', permission }), task('t2', 'review', { state: 'running' })], [project], everything)
  assert.deepEqual(updates.map((u) => [u.key, u.kind, u.detail]), [['OPA-1', 'permission', 'npm publish']])
})

test('done is news only straight from working, not after the user approved a review', () => {
  const reviewed = currentMilestones([task('t1', 'review', { runId: 'r1' })], [project])
  assert.equal(detectUpdates(reviewed, [task('t1', 'done')], [project], everything).updates.length, 0)
  const working = currentMilestones([task('t2', 'working', { state: 'running' })], [project])
  assert.deepEqual(detectUpdates(working, [task('t2', 'done')], [project], everything).updates.map((u) => u.kind), ['done'])
})

test('unfollowed tasks are not told but still remembered, so following later brings no old news', () => {
  const tasks = [task('t1', 'review', { runId: 'r1' })]
  const quiet = detectUpdates(new Map(), tasks, [project], () => false)
  assert.equal(quiet.updates.length, 0)
  assert.equal(detectUpdates(quiet.milestones, tasks, [project], everything).updates.length, 0)
})

test('"mine" follows the tasks on the Delegate\'s ticket cards in any conversation', () => {
  const current = [{ id: 'a', author: 'delegate', text: '', taskRefs: ['t1'], createdAt: '' }] as DelegateMessage[]
  const earlier = [{ id: 'b', author: 'delegate', text: '', taskRefs: ['t2'], createdAt: '' }] as DelegateMessage[]
  const follows = followedTasks('mine', [current, earlier])
  assert.deepEqual(['t1', 't2', 't3'].map((id) => follows(task(id, 'working'))), [true, true, false])
  assert.equal(followedTasks('off', [current])(task('t1', 'working')), false)
  assert.equal(followedTasks('all', [])(task('t9', 'working')), true)
})

test('only the latest update per task waits, and one that stopped being true is dropped', () => {
  const question = { taskId: 't1', key: 'OPA-1', title: 'A', kind: 'question' as const }
  const review = { taskId: 't1', key: 'OPA-1', title: 'A', kind: 'review' as const }
  const other = { taskId: 't2', key: 'OPA-2', title: 'B', kind: 'review' as const }
  const waiting = mergeUpdates([question, other], [review])
  assert.deepEqual(waiting, [other, review])
  assert.deepEqual(stillStanding(waiting, new Map([['t1', 'review:r1']])), [review])
})

test('each update goes to the project its task belongs to', () => {
  const update = (taskId: string, key: string) => ({ taskId, key, title: key, kind: 'review' as const })
  const tasks = [{ id: 'a', projectId: 'scp' }, { id: 'b', projectId: 'opa' }, { id: 'c', projectId: 'opa' }]
  const split = updatesByProject([update('b', 'OPA-14'), update('a', 'SCP-3'), update('c', 'OPA-16'), update('gone', 'OPA-1')], tasks)
  assert.deepEqual(Object.fromEntries([...split].map(([project, updates]) => [project, updates.map((u) => u.key)])), { opa: ['OPA-14', 'OPA-16'], scp: ['SCP-3'] })
})

test('a task finished without review tells what merged, for the Delegate’s one sentence', () => {
  const merged: ThreadEntry = { kind: 'event', id: 'e1', createdAt: '2026-11-12T12:00:00.000Z', text: 'Finished without review. Merged `scop/opa-6` into `main`.', tone: 'success' }
  const before = currentMilestones([task('t6', 'working', { state: 'running' })], [project])
  const { updates } = detectUpdates(before, [task('t6', 'done', {}, [merged])], [project], everything)
  assert.deepEqual(updates.map((u) => [u.key, u.kind, u.detail]), [['OPA-6', 'done', 'Finished without review. Merged `scop/opa-6` into `main`.']])
  assert.equal(plainUpdates(updates), 'OPA-6 is done. Merged `scop/opa-6` into `main`.')
  assert.equal(plainUpdates([{ ...updates[0], detail: undefined }]), 'OPA-6 is done.')
})

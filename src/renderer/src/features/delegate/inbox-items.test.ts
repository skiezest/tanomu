import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Project, Task, ThreadEntry } from '@shared/types'
import { inboxItems, keepPlace, reviewSummary, step } from './inbox-items'

const project = {
  id: 'p1',
  statuses: [
    { id: 'inbox', name: 'Inbox', category: 'backlog', color: 'gray' },
    { id: 'working', name: 'Working', category: 'active', color: 'yellow' },
    { id: 'input', name: 'Needs you', category: 'input', color: 'orange' },
    { id: 'review', name: 'Review', category: 'review', color: 'mono' },
  ],
} as Project

const at = (minute: number) => `2026-11-10T12:${String(minute).padStart(2, '0')}:00.000Z`
const asks = (id: string, minute: number, text = 'Which?'): ThreadEntry => ({ kind: 'message', id, createdAt: at(minute), author: 'agent', text })
const movedTo = (to: string, minute: number): ThreadEntry => ({ kind: 'status', id: `s${minute}`, createdAt: at(minute), from: 'working', to, by: 'agent' })

function task(id: string, statusId: string, thread: ThreadEntry[], state: Task['agent']['state'] = 'done'): Task {
  return { id, projectId: 'p1', statusId, thread, agent: { state }, updatedAt: at(59) } as Task
}

test('questions come before reviews, each oldest first', () => {
  const items = inboxItems(
    [
      task('r-new', 'review', [asks('a1', 1, 'Done: new'), movedTo('review', 30)]),
      task('q-new', 'input', [asks('a2', 20)]),
      task('r-old', 'review', [asks('a3', 2, 'Done: old'), movedTo('review', 10)]),
      task('q-old', 'input', [asks('a4', 5)]),
      task('busy', 'working', [asks('a5', 1)], 'running'),
    ],
    [project],
  )
  assert.deepEqual(
    items.map((item) => `${item.kind}:${item.taskId}`),
    ['question:q-old', 'question:q-new', 'review:r-old', 'review:r-new'],
  )
})

test('a review whose agent is working again is not waiting on you', () => {
  assert.deepEqual(inboxItems([task('r', 'review', [movedTo('review', 1)], 'running')], [project]), [])
})

test('an answered question leaves the inbox', () => {
  const answered = task('q', 'input', [asks('a1', 1), { kind: 'message', id: 'u1', createdAt: at(2), author: 'user', text: 'Yes' }])
  assert.deepEqual(inboxItems([answered], [project]), [])
})

test('the review shows what the agent said last', () => {
  assert.equal(reviewSummary(task('r', 'review', [asks('a1', 1, 'Plan'), asks('a2', 2, 'Done, see screenshots')])), 'Done, see screenshots')
})

test('stepping stays inside the list', () => {
  assert.equal(step(0, -1, 3), 0)
  assert.equal(step(2, 1, 3), 2)
  assert.equal(step(1, 1, 3), 2)
  assert.equal(step(4, 0, 0), 0)
})

test('keeps its place on the same task when the list changes', () => {
  const a = { kind: 'question', taskId: 'a' } as never
  const b = { kind: 'question', taskId: 'b' } as never
  const c = { kind: 'review', taskId: 'c' } as never
  assert.equal(keepPlace([a, b, c], [b, c], 1), 0)
  // The answered item left: stay at the same position, which is now the next one.
  assert.equal(keepPlace([a, b, c], [a, c], 1), 1)
  assert.equal(keepPlace([a, b], [a], 1), 0)
})

test('scoped to one project, the inbox holds only that project\'s tasks', () => {
  const other = { ...project, id: 'p2', statuses: project.statuses.map((s) => ({ ...s, id: `p2-${s.id}` })) } as Project
  const elsewhere = { ...task('q-other', 'p2-input', [asks('a9', 3)]), projectId: 'p2' }
  const tasks = [task('q-here', 'input', [asks('a8', 4)]), elsewhere]
  assert.deepEqual(inboxItems(tasks, [project]).map((i) => i.taskId), ['q-here'])
  assert.deepEqual(inboxItems(tasks, [other]).map((i) => i.taskId), ['q-other'])
  assert.deepEqual(inboxItems(tasks, [project, other]).map((i) => i.taskId), ['q-other', 'q-here'])
})

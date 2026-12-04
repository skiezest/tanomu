import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Project, Task, ThreadEntry } from '@shared/types'
import { answerOf, newQuestions } from './questions'

const at = '2026-11-10T12:00:00.000Z'
const project = {
  id: 'p1',
  statuses: [
    { id: 'todo', name: 'Inbox', category: 'backlog', color: 'gray' },
    { id: 'input', name: 'Needs you', category: 'input', color: 'orange' },
  ],
} as Project

const agentSays = (id: string, text: string): ThreadEntry => ({ kind: 'message', id, createdAt: at, author: 'agent', text })
const userSays = (id: string, text: string): ThreadEntry => ({ kind: 'message', id, createdAt: at, author: 'user', text })
const moved = (id: string): ThreadEntry => ({ kind: 'status', id, createdAt: at, from: 'todo', to: 'input', by: 'agent' })
const task = (statusId: string, thread: ThreadEntry[]) => ({ id: 't1', projectId: 'p1', statusId, thread }) as Task
const seen = (...entryIds: string[]) => new Set(entryIds)

test('finds the latest agent message of a task waiting for input', () => {
  const waiting = task('input', [agentSays('a1', 'Plan'), agentSays('a2', 'Old icon or new?'), moved('s1')])
  assert.deepEqual(newQuestions([waiting], [project], seen()), [{ taskId: 't1', entryId: 'a2', text: 'Old icon or new?' }])
})

test('an answer closes the question while the task is still in input', () => {
  const answered = task('input', [agentSays('a1', 'Which?'), moved('s1'), userSays('u1', 'New')])
  assert.deepEqual(newQuestions([answered], [project], seen('a1')), [])
})

test('reports each question once', () => {
  const waiting = task('input', [agentSays('a2', 'Old icon or new?'), moved('s1')])
  assert.deepEqual(newQuestions([waiting], [project], seen('a2')), [])
})

test('ignores tasks that are not waiting', () => {
  assert.deepEqual(newQuestions([task('todo', [agentSays('a1', 'Hi')])], [project], seen()), [])
})

test('falls back to the status move when the agent asked nothing new since the user replied', () => {
  const waiting = task('input', [agentSays('a1', 'Which?'), userSays('u1', 'New'), moved('s2')])
  assert.deepEqual(newQuestions([waiting], [project], seen('a1')), [{ taskId: 't1', entryId: 's2', text: 'Needs your input.' }])
})

test('finds the user answer after a question', () => {
  const thread = [agentSays('a1', 'Which?'), moved('s1'), userSays('u1', 'The new one')]
  assert.equal(answerOf(task('active', thread), 'a1')?.text, 'The new one')
  assert.equal(answerOf(task('input', thread.slice(0, 2)), 'a1'), undefined)
})

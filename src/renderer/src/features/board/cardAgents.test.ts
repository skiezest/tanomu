import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Task, ThreadEntry } from '@shared/types'
import { cardAgentRows, FINISHED_ROW_MS } from './cardAgents'

const now = Date.parse('2026-11-12T16:00:00.000Z')
const ago = (ms: number) => new Date(now - ms).toISOString()
const sub = (id: string, state: 'running' | 'done', finishedAt?: string): ThreadEntry => ({
  kind: 'subagent',
  id,
  createdAt: ago(60_000),
  agent: { id, name: id, parentId: 'lead' },
  task: `task ${id}`,
  state,
  finishedAt,
})
const task = (thread: ThreadEntry[]) => ({ thread, agent: { state: 'running' } }) as unknown as Task
const names = (thread: ThreadEntry[]) => cardAgentRows(task(thread), now).map((row) => row.name)

test('finished subagents leave the card a few seconds after they end', () => {
  const thread = [sub('reviewer-logic', 'done', ago(FINISHED_ROW_MS + 1)), sub('reviewer-docs', 'done', ago(2000)), sub('comment-sweeper', 'running')]
  assert.deepEqual(names(thread), ['Tanomu', 'reviewer-docs', 'comment-sweeper'])
})

test('subagents finished before this was recorded are gone', () => {
  assert.deepEqual(names([sub('reviewer-naming', 'done')]), ['Tanomu'])
})

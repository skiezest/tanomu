import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { AgentState, Task } from '@shared/types'
import { focusAfterFolding, groupOf, isCollapsed, layoutOf, listOrder, oneLine, otherLayout, rowActivity, toggleGroup, visibleRows, type RowFacts } from './listView'

const now = Date.UTC(2026, 10, 22, 12)

function task(agent: Partial<AgentState> = {}, extra: Partial<Task> = {}): Task {
  return {
    id: 't1',
    projectId: 'p',
    number: 1,
    title: 'A task',
    description: '',
    statusId: 's',
    priority: 0,
    labelIds: [],
    kind: 'code',
    attachments: [],
    mapIds: [],
    workspace: {},
    agent: { state: 'idle', ...agent },
    thread: [],
    rank: 1,
    createdAt: new Date(now).toISOString(),
    updatedAt: new Date(now).toISOString(),
    ...extra,
  } as Task
}

const facts = (extra: Partial<RowFacts> = {}): RowFacts => ({ category: 'backlog', phase: 'plan', now, ...extra })

test('a project starts on the board and switches between board and list', () => {
  assert.equal(layoutOf({}), 'board')
  assert.equal(layoutOf(undefined), 'board')
  assert.equal(layoutOf({ taskLayout: 'list' }), 'list')
  assert.equal(otherLayout('board'), 'list')
  assert.equal(otherLayout('list'), 'board')
})

test('groups fold and open', () => {
  assert.deepEqual(toggleGroup(undefined, 'done'), ['done'])
  assert.deepEqual(toggleGroup(['done', 'inbox'], 'done'), ['inbox'])
  assert.equal(isCollapsed({ collapsedGroups: ['done'] }, 'done'), true)
  assert.equal(isCollapsed({}, 'done'), false)
})

test('a folded group shows no rows, except one dragged through it', () => {
  assert.deepEqual(visibleRows(['a', 'b'], false), ['a', 'b'])
  assert.deepEqual(visibleRows(['a', 'b'], true), [])
  assert.deepEqual(visibleRows(['a', 'b'], true, 'b'), ['b'])
  assert.deepEqual(visibleRows(['a', 'b'], true, 'z'), [])
})

test('the keyboard runs through open groups top to bottom, skipping folded ones', () => {
  const columns = { inbox: ['a', 'b'], working: ['c'], done: ['d', 'e'] }
  assert.deepEqual(listOrder(columns, ['inbox', 'working', 'done'], undefined), ['a', 'b', 'c', 'd', 'e'])
  assert.deepEqual(listOrder(columns, ['inbox', 'working', 'done'], ['working']), ['a', 'b', 'd', 'e'])
  // Statuses hidden from the board (canceled) are not in the order at all.
  assert.deepEqual(listOrder({ ...columns, canceled: ['x'] }, ['inbox', 'done'], []), ['a', 'b', 'd', 'e'])
})

test('a row tells what the agent is doing, in the order the card does', () => {
  assert.deepEqual(rowActivity(task(), facts()), { kind: 'none' })
  assert.deepEqual(rowActivity(task(), facts({ movingTo: 'Working', question: { text: 'Which?', answers: 2 } })), { kind: 'moving', text: 'Working' })
  assert.deepEqual(rowActivity(task({ state: 'waiting' }), facts({ category: 'input', question: { text: '**Which** colour?\n\n1. Red', answers: 2 } })), {
    kind: 'question',
    text: 'Which colour?',
    answers: 2,
  })
  assert.equal(rowActivity(task({ state: 'done' }), facts({ category: 'review' })).kind, 'ready')
  assert.deepEqual(rowActivity(task(), facts({ blockedBy: 'SCP-4' })), { kind: 'blocked', text: 'Blocked by SCP-4' })
  assert.equal(rowActivity(task({ state: 'queued' }), facts({ category: 'active' })).kind, 'queued')
  assert.deepEqual(rowActivity(task({ state: 'running', activity: 'Running the tests' }), facts({ category: 'active', phase: 'verify' })), {
    kind: 'working',
    text: 'Running the tests',
    phase: 'verify',
    helpers: 0,
  })
  assert.equal(rowActivity(task({ state: 'error' }), facts({ category: 'active' })).kind, 'failed')
})

test('finished work stops saying it failed or waits', () => {
  assert.equal(rowActivity(task({ state: 'error' }), facts({ category: 'done' })).kind, 'none')
  assert.equal(rowActivity(task(), facts({ category: 'done', blockedBy: 'SCP-4' })).kind, 'none')
  // A running agent outranks a blocker, as on the card.
  assert.equal(rowActivity(task({ state: 'running' }), facts({ category: 'active', blockedBy: 'SCP-4' })).kind, 'working')
})

test('a working row counts the subagents still at it', () => {
  const sub = (id: string, state: 'running' | 'done') => ({
    kind: 'subagent' as const,
    id,
    createdAt: new Date(now).toISOString(),
    agent: { id, name: id, parentId: 'lead' },
    task: 'Look around',
    state,
    ...(state === 'done' && { finishedAt: new Date(now - 1000).toISOString(), result: 'Done' }),
  })
  const t = task({ state: 'running' }, { thread: [sub('a', 'running'), sub('b', 'running'), sub('c', 'done')] as Task['thread'] })
  const row = rowActivity(t, facts({ category: 'active', phase: 'build' }))
  assert.equal(row.kind, 'working')
  assert.equal(row.kind === 'working' && row.helpers, 2)
  assert.equal(row.kind === 'working' && row.text, 'Coordinating 2 subagents')
})

test('one line of markdown, without its markup', () => {
  assert.equal(oneLine('\n\n## Pick a [colour](https://x.y)\nmore'), 'Pick a colour')
  assert.equal(oneLine('- `npm test` or *not*'), 'npm test or not')
  assert.equal(oneLine(''), '')
})

test('folding the focused row’s group moves focus to the nearest open row', () => {
  const columns = { inbox: ['a', 'b'], working: ['c'], review: [], done: ['d'] }
  const ids = ['inbox', 'working', 'review', 'done']
  assert.equal(focusAfterFolding(columns, ids, [], 'inbox'), 'c')
  // Past empty and folded groups, to the next one with rows.
  assert.equal(focusAfterFolding(columns, ids, ['done'], 'working'), 'b')
  assert.equal(focusAfterFolding(columns, ids, [], 'working'), 'd')
  assert.equal(focusAfterFolding(columns, ids, [], 'done'), 'c')
  assert.equal(focusAfterFolding(columns, ids, ['inbox', 'working'], 'done'), undefined)
  assert.equal(groupOf(columns, 'c'), 'working')
  assert.equal(groupOf(columns, 'z'), undefined)
})

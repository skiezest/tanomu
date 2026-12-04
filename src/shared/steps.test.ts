import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fallbackColumn, freshName, insertStep, moveColumn } from './steps'
import type { Status } from './types'

const column = (id: string, category: Status['category'], instructions?: string): Status => ({ id, name: id, category, color: 'gray', instructions })

const board = [
  column('inbox', 'backlog'),
  column('working', 'active'),
  column('tests', 'active', 'Run the tests'),
  column('screens', 'active', 'Screenshot each screen'),
  column('needs', 'input'),
  column('review', 'review'),
  column('done', 'done'),
]
const ids = (statuses: readonly Status[]) => statuses.map((s) => s.id)

test('a step added from an agent column runs right after it', () => {
  assert.deepEqual(ids(insertStep(board, column('new', 'active'), 'working')), ['inbox', 'working', 'new', 'tests', 'screens', 'needs', 'review', 'done'])
  assert.deepEqual(ids(insertStep(board, column('new', 'active'), 'tests')), ['inbox', 'working', 'tests', 'new', 'screens', 'needs', 'review', 'done'])
})

test('a step added from any other column goes after the last agent column, before Needs you', () => {
  for (const from of ['inbox', 'review', undefined]) {
    assert.deepEqual(ids(insertStep(board, column('new', 'active'), from)), ['inbox', 'working', 'tests', 'screens', 'new', 'needs', 'review', 'done'])
  }
})

test('a board without agent columns gets its first step before Needs you and Review', () => {
  const plain = board.filter((s) => s.category !== 'active')
  assert.deepEqual(ids(insertStep(plain, column('new', 'active'))), ['inbox', 'new', 'needs', 'review', 'done'])
})

test('new steps get a name no column has, compared loosely', () => {
  assert.equal(freshName(board), 'New step')
  assert.equal(freshName([...board, { name: 'new-step' }]), 'New step 2')
  assert.equal(freshName([...board, { name: 'New step' }, { name: 'New step 2' }]), 'New step 3')
})

test('moving a column swaps it with its neighbour and stops at the edges', () => {
  assert.deepEqual(ids(moveColumn(board, 'screens', -1)), ['inbox', 'working', 'screens', 'tests', 'needs', 'review', 'done'])
  assert.deepEqual(ids(moveColumn(board, 'tests', 1)), ['inbox', 'working', 'screens', 'tests', 'needs', 'review', 'done'])
  assert.deepEqual(ids(moveColumn(board, 'inbox', -1)), ids(board))
  assert.deepEqual(ids(moveColumn(board, 'done', 1)), ids(board))
  assert.deepEqual(ids(moveColumn(board, 'missing', 1)), ids(board))
})

test('a deleted step hands its tasks to the first agent column', () => {
  assert.equal(fallbackColumn(board, 'screens')?.id, 'working')
  assert.equal(fallbackColumn(board, 'working')?.id, 'tests')
})

test('a column of its own kind hands its tasks to its neighbour, the left one first', () => {
  assert.equal(fallbackColumn(board, 'review')?.id, 'needs')
  assert.equal(fallbackColumn(board, 'inbox')?.id, 'working')
})

test('the only column has nowhere to send its tasks', () => {
  assert.equal(fallbackColumn([column('inbox', 'backlog')], 'inbox'), undefined)
  assert.equal(fallbackColumn(board, 'missing'), undefined)
})

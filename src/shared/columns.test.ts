import assert from 'node:assert/strict'
import { test } from 'node:test'
import { agentColumnFor, nextCheckpoint, placeOnBoard } from './columns'
import type { Status, ThreadEntry } from './types'

const column = (id: string, category: Status['category'], instructions?: string): Status => ({ id, name: id, category, color: 'gray', instructions })

const board = [
  column('inbox', 'backlog'),
  column('working', 'active'),
  column('qa', 'active', 'Run the tests'),
  column('design', 'active', 'Screenshot each screen'),
  column('needs', 'input', 'Ignored: not an agent column'),
  column('review', 'review'),
  column('done', 'done'),
]

const moved = (from: string, to: string): ThreadEntry => ({ kind: 'status', id: `${from}-${to}`, createdAt: '', from, to, by: 'agent' })

test('finished work stops at each checkpoint to its right, in board order, then goes on', () => {
  assert.equal(nextCheckpoint(board, 'working')?.id, 'qa')
  assert.equal(nextCheckpoint(board, 'qa')?.id, 'design')
  assert.equal(nextCheckpoint(board, 'design'), undefined)
})

test('a board without instructions has no checkpoints', () => {
  assert.equal(nextCheckpoint(board.map((s) => ({ ...s, instructions: undefined })), 'working'), undefined)
})

test('a task in an agent column stays there when the agent picks it up again', () => {
  assert.equal(agentColumnFor(board, { statusId: 'qa', thread: [] })?.id, 'qa')
})

test('answering a question sends the task back to the column it asked from', () => {
  assert.equal(agentColumnFor(board, { statusId: 'needs', thread: [moved('working', 'qa'), moved('qa', 'needs')] })?.id, 'qa')
})

test('sending work back from Review starts over in the first agent column', () => {
  assert.equal(agentColumnFor(board, { statusId: 'review', thread: [moved('qa', 'review')] })?.id, 'working')
})

test('a run follows the board as it is now: a column still there keeps its place', () => {
  const reordered = [board[0], board[1], board[3], board[2], ...board.slice(4)]
  assert.equal(placeOnBoard(reordered, board, 'qa'), 'qa')
  assert.equal(nextCheckpoint(reordered, placeOnBoard(reordered, board, 'working')), reordered[2])
  assert.equal(placeOnBoard(reordered, board, undefined), undefined)
})

test('a run whose column was deleted carries on from the column before it', () => {
  const withoutQa = board.filter((s) => s.id !== 'qa')
  assert.equal(placeOnBoard(withoutQa, board, 'qa'), 'working')
  // So it goes on to the next step, not back through the ones it passed.
  assert.equal(nextCheckpoint(withoutQa, placeOnBoard(withoutQa, board, 'qa'))?.id, 'design')
  assert.equal(placeOnBoard(board.slice(1), board, 'inbox'), undefined)
})

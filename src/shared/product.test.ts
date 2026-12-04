import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BOARD_ENABLED, hasCommand, isBoardCommand } from './product'

test('task, agent, review, board, Delegate and agent-setup commands belong to the board', () => {
  for (const id of ['task.create', 'agent.start', 'review.approve', 'board.layout', 'delegate.toggle', 'go.board', 'go.agents', 'go.guide', 'project.skipReview', 'go.agentSettings', 'go.accounts', 'go.connectors', 'limits.show', 'account.add', 'demo.open']) assert.equal(isBoardCommand(id), true, id)
})

test('maps, projects, settings and app commands stay', () => {
  for (const id of ['go.maps', 'maps.graph', 'sidebar.toggle', 'project.new', 'project.openFolder', 'go.settings', 'palette.open', 'install.start']) {
    assert.equal(isBoardCommand(id), false, id)
    assert.equal(hasCommand(id), true, id)
  }
})

test('board commands exist only while the board is on', () => {
  assert.equal(hasCommand('task.create'), BOARD_ENABLED)
})

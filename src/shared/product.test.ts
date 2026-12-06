import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BOARD_ENABLED, DELEGATE_ENABLED, DELEGATE_SCOPE, commandExists, delegateScopeOf, hasCommand, isBoardCommand, isDelegateCommand, settingsSectionExists } from './product'

const allOn = { board: true, delegate: true }
const skillsWithDelegate = { board: false, delegate: true }
const skillsAlone = { board: false, delegate: false }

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

test('the Delegate keeps its own commands and the account it runs on when the board is off', () => {
  for (const id of ['delegate.toggle', 'delegate.placement', 'delegate.undo', 'delegate.news', 'go.accounts', 'account.add', 'account.next', 'dictation.toggle']) {
    assert.equal(isDelegateCommand(id), true, id)
    assert.equal(commandExists(id, skillsWithDelegate), true, id)
    assert.equal(commandExists(id, skillsAlone), false, id)
    assert.equal(commandExists(id, allOn), true, id)
  }
})

test('with the Delegate on and the board off, nothing that files, runs or reviews tasks comes back', () => {
  for (const id of ['task.create', 'task.account', 'agent.start', 'review.approve', 'queue.next', 'go.board', 'go.agents', 'go.guide', 'go.agentSettings', 'go.connectors', 'go.devices', 'limits.show', 'demo.open', 'project.skipReview']) {
    assert.equal(commandExists(id, skillsWithDelegate), false, id)
  }
})

test('the Delegate brings back the Accounts page, and only that of the board settings', () => {
  assert.equal(settingsSectionExists('accounts', skillsWithDelegate), true)
  assert.equal(settingsSectionExists('accounts', skillsAlone), false)
  for (const section of ['statuses', 'agents', 'integrations', 'devices']) assert.equal(settingsSectionExists(section, skillsWithDelegate), false, section)
  for (const section of ['general', 'project', 'shortcuts', 'design', 'about']) assert.equal(settingsSectionExists(section, skillsAlone), true, section)
  for (const section of ['statuses', 'agents', 'accounts', 'integrations', 'devices']) assert.equal(settingsSectionExists(section, allOn), true, section)
})

test('the Delegate works on the board when there is one, else on the mind maps and skills', () => {
  assert.equal(delegateScopeOf(true), 'board')
  assert.equal(delegateScopeOf(false), 'maps')
  assert.equal(DELEGATE_SCOPE, delegateScopeOf(BOARD_ENABLED))
})

test('this build’s Delegate commands follow its switches', () => {
  assert.equal(hasCommand('delegate.toggle'), BOARD_ENABLED || DELEGATE_ENABLED)
})

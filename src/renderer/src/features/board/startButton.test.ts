import assert from 'node:assert/strict'
import { test } from 'node:test'
import { quietAgentAction } from './startButton'

test('starting the agent is the primary action while the task is still to do or in progress', () => {
  for (const category of ['backlog', 'todo', 'active', 'input'] as const) assert.equal(quietAgentAction(category), false)
  assert.equal(quietAgentAction(undefined), false)
})

test('in review, done or canceled, running again steps back so Approve stays the one loud button', () => {
  for (const category of ['review', 'done', 'canceled'] as const) assert.equal(quietAgentAction(category), true)
})

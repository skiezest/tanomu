import { test } from 'node:test'
import assert from 'node:assert/strict'
import { READY_BODY, waitingBody, waitingHint, waitingTitle } from './updateCopy'

test('the ready toast says Restart to update waits for agents', () => {
  assert.match(READY_BODY, /waits until they finish/)
})

test('the waiting copy counts the agents left and names the version', () => {
  assert.equal(waitingTitle(1), 'Waiting for an agent to finish')
  assert.equal(waitingTitle(3), 'Waiting for 3 agents to finish')
  assert.equal(waitingTitle(0), 'Restarting')
  assert.equal(waitingBody('0.2.0'), 'Then Tanomu restarts into 0.2.0.')
  assert.match(waitingHint('0.2.0'), /^Then Tanomu restarts into 0\.2\.0\. Restart now to skip the wait/)
})

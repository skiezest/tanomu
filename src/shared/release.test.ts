import { test } from 'node:test'
import assert from 'node:assert/strict'
import { restartStep, type UpdateState } from './release'

const ready: UpdateState = { kind: 'ready', version: '0.2.0' }
const waiting: UpdateState = { kind: 'waiting', version: '0.2.0', agents: 2 }

test('Restart to update restarts at once when no agent is running', () => {
  assert.equal(restartStep(ready, 0), 'restart')
})

test('Restart to update waits while agents are mid-run', () => {
  assert.equal(restartStep(ready, 1), 'wait')
  assert.equal(restartStep(waiting, 2), 'wait')
})

test('a waiting restart goes ahead once the last agent finishes', () => {
  assert.equal(restartStep(waiting, 0), 'restart')
})

test('Restart now goes ahead whatever is running', () => {
  assert.equal(restartStep(ready, 3, true), 'restart')
  assert.equal(restartStep(waiting, 3, true), 'restart')
})

test('nothing to restart into without a downloaded update', () => {
  for (const state of [{ kind: 'idle' }, { kind: 'checking' }, { kind: 'downloading', version: '0.2.0', percent: 40 }, { kind: 'unavailable', reason: '' }] as UpdateState[]) {
    assert.equal(restartStep(state, 0), undefined)
    assert.equal(restartStep(state, 0, true), undefined)
  }
})

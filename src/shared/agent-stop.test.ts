import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { AgentRunState, PermissionRequest } from './types'
import { canStop } from './agent-stop'

const permission = { id: 'p1', tool: 'Bash', summary: 'npm test' } as unknown as PermissionRequest

test('Stop shows while a run is pending or its process is alive', () => {
  assert.equal(canStop({ state: 'queued' }), true, 'worktree setup, request on its way, CLI launching')
  assert.equal(canStop({ state: 'running' }), true, 'working, waiting on background work, retrying a usage limit')
})

test('Stop shows while the agent waits on a permission: the CLI is alive, paused on your answer', () => {
  assert.equal(canStop({ state: 'waiting', permission }), true)
  // A permission left over from a lost run still offers Stop, which clears it.
  assert.equal(canStop({ state: 'error', permission }), true)
})

test('Stop hides once nothing is alive or pending', () => {
  const settled: AgentRunState[] = ['idle', 'waiting', 'done', 'error', 'stopped']
  for (const state of settled) assert.equal(canStop({ state }), false, state)
})

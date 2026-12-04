import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { BuildSource } from '@shared/release'
import { pendingCopy, pendingHint, phaseOf, stepCopy, stepHint, tilde, waitBody } from './installCopy'

const source = (over: Partial<BuildSource> = {}): BuildSource => ({
  checkout: '/Users/alex/scop',
  built: { commit: '30d35b5ca377b5af493ba2fc9b7b3e19ebdac6e1', branch: 'main', dirty: false, at: '2026-11-17T12:00:00.000Z' },
  branch: 'main',
  head: '9c858c5f17267f82f39167459c7356ed42cc20dc',
  ahead: [{ sha: '9c858c5', subject: 'Install from a Scop task' }],
  aheadCount: 1,
  dirty: false,
  ...over,
})

test('says what installing would bring in', () => {
  assert.deepEqual(pendingCopy(source()), { label: '1 new commit on main', fresh: true })
  assert.deepEqual(pendingCopy(source({ aheadCount: 4 })), { label: '4 new commits on main', fresh: true })
  assert.deepEqual(pendingCopy(source({ aheadCount: 0, ahead: [] })), { label: 'Up to date with main', fresh: false })
  assert.deepEqual(pendingCopy(source({ aheadCount: 0, ahead: [], dirty: true })), { label: 'Uncommitted changes on main', fresh: true })
  assert.deepEqual(pendingCopy(source({ aheadCount: undefined })), { label: 'main is at 9c858c5', fresh: true })
  assert.deepEqual(pendingCopy(source({ built: undefined, branch: 'scop/scp-12' })), { label: 'Install scop/scp-12 at 9c858c5', fresh: true })
})

test('warns about uncommitted changes and running agents before installing', () => {
  assert.equal(pendingHint(source(), 0), 'Checks and builds take a few minutes, then Tanomu restarts when it’s done.')
  assert.equal(pendingHint(source(), 1), 'Checks and builds take a few minutes, then Tanomu restarts once 1 running agent finishes.')
  assert.equal(
    pendingHint(source({ dirty: true }), 3),
    'Uncommitted changes in ~/scop are built too. Checks and builds take a few minutes, then Tanomu restarts once 3 running agents finish.',
  )
  assert.match(pendingHint(source({ built: undefined }), 0), /^Replaces \/Applications\/Tanomu\.app/)
})

test('names each step of a running install', () => {
  const at = { kind: 'running' as const, startedAt: '2026-11-17T12:00:00.000Z' }
  assert.equal(stepCopy({ ...at, step: 'checks' }), 'Running the typecheck and tests')
  assert.equal(stepCopy({ ...at, step: 'wait' }), 'Getting ready to restart')
  assert.equal(stepCopy({ ...at, step: 'wait', agents: 2 }), 'Waiting for 2 agents to finish')
  assert.equal(stepCopy({ ...at, step: 'notice' }, 7), 'Restarting Tanomu in 7s')
  assert.equal(stepCopy({ ...at, step: 'notice' }, -1), 'Restarting Tanomu in 0s')
  assert.deepEqual(stepHint({ ...at, step: 'build', line: '✓ 2140 modules transformed.' }), { text: '✓ 2140 modules transformed.', output: true })
  assert.equal(stepHint({ ...at, step: 'wait' }), undefined)
  assert.deepEqual(phaseOf({ ...at, step: 'sign' }), 1)
  assert.deepEqual(phaseOf({ ...at, step: 'notice' }), 2)
})

test('shortens home folders', () => {
  assert.equal(tilde('/Users/alex/scop'), '~/scop')
  assert.equal(tilde('/Users/alex'), '~')
  assert.equal(tilde('/opt/scop'), '/opt/scop')
})

test('the wait toast says what it waits for, and that restarting now is safe', () => {
  assert.equal(waitBody(1), 'Tanomu restarts once 1 agent finishes. Agents resume afterwards, so now is fine too.')
  assert.equal(waitBody(3), 'Tanomu restarts once 3 agents finish. Agents resume afterwards, so now is fine too.')
  assert.equal(waitBody(undefined), 'Tanomu restarts once running agents finish. Agents resume afterwards, so now is fine too.')
  assert.equal(waitBody(0), 'Tanomu restarts in a moment. Agents resume afterwards.')
})

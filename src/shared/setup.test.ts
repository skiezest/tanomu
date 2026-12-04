import { test } from 'node:test'
import assert from 'node:assert/strict'
import { currentStep, setupDone, setupSteps } from './setup'

const none = { claudeReady: false, hasProject: false, hasMap: false, hasDelegatedTask: false, hasApprovedTask: false }

test('a new user starts on connecting Claude', () => {
  assert.equal(currentStep(setupSteps(none)), 'claude')
})

test('the current step is the first open one, even when later ones are done', () => {
  const steps = setupSteps({ ...none, claudeReady: true, hasMap: true })
  assert.equal(currentStep(steps), 'project')
})

test('work an agent did implies Claude is connected', () => {
  const steps = setupSteps({ ...none, hasProject: true, hasMap: true, hasApprovedTask: true })
  assert.equal(setupDone(steps), true)
  assert.equal(currentStep(steps), undefined)
})

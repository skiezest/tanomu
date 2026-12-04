import assert from 'node:assert/strict'
import { test } from 'node:test'
import { withAsked } from './delegate-tools'

test("a Delegate task leads with the user's own words, quoted, then the brief", () => {
  assert.equal(withAsked('fix the paywall\nit crashes', 'Goal: no crash.'), '> fix the paywall\n> it crashes\n\nGoal: no crash.')
  assert.equal(withAsked('fix it', undefined), '> fix it')
  assert.equal(withAsked('  ', 'Brief'), 'Brief')
  // Already quoted in the brief: not repeated.
  assert.equal(withAsked('fix it', 'The user said "fix it".'), 'The user said "fix it".')
})

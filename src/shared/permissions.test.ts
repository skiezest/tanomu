import assert from 'node:assert/strict'
import { test } from 'node:test'
import { permissionAnswer, ruleLabel } from './permissions'
import type { PermissionOption } from './types'

const three: PermissionOption[] = [
  { label: 'Allow', decision: 'allow' },
  { label: 'Always allow `git` in SCP', decision: 'always' },
  { label: 'Deny', decision: 'deny' },
]
const risky: PermissionOption[] = [
  { label: 'Allow once', decision: 'allow' },
  { label: 'Deny', decision: 'deny' },
]

test('numbers and labels pick the request’s own options', () => {
  assert.deepEqual(permissionAnswer('2', { options: three }), { decision: 'always' })
  assert.deepEqual(permissionAnswer('2', { options: risky }), { decision: 'deny' })
  assert.deepEqual(permissionAnswer('Always allow `git` in SCP', { options: three }), { decision: 'always' })
})

test('plain words answer too, and anything unclear is a no with the user’s words', () => {
  assert.deepEqual(permissionAnswer('go ahead', { options: three }), { decision: 'allow' })
  assert.deepEqual(permissionAnswer('Yes!', { options: three }), { decision: 'allow' })
  assert.deepEqual(permissionAnswer('always', { options: three }), { decision: 'always' })
  assert.deepEqual(permissionAnswer('always', { options: risky }), { decision: 'allow' })
  assert.deepEqual(permissionAnswer('no', { options: three }), { decision: 'deny' })
  assert.deepEqual(permissionAnswer('use the staging branch instead', { options: three }), { decision: 'deny', message: 'use the staging branch instead' })
})

test('rules read as words', () => {
  assert.equal(ruleLabel('bash:git'), '`git` commands')
  assert.equal(ruleLabel('edits'), 'File edits in the task’s folder')
  assert.equal(ruleLabel('tool:WebFetch'), 'WebFetch')
})

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LatestStarts } from './starts'

test('a newer send for the same project cancels the one still starting', () => {
  const starts = new LatestStarts<string>()
  const first = starts.claim('opa')
  const second = starts.claim('opa')
  assert.equal(first(), false)
  assert.equal(second(), true)
})

test('projects start independently', () => {
  const starts = new LatestStarts<string>()
  const opa = starts.claim('opa')
  const scp = starts.claim('scp')
  assert.equal(opa(), true)
  assert.equal(scp(), true)
})

test('a stop cancels the start in progress, and only that project’s', () => {
  const starts = new LatestStarts<string>()
  const opa = starts.claim('opa')
  const scp = starts.claim('scp')
  starts.cancel('opa')
  assert.equal(opa(), false)
  assert.equal(scp(), true)
  starts.cancelAll()
  assert.equal(scp(), false)
})

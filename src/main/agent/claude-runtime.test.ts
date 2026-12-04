import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { isNewer, matchesIntegrity, platformPackage } from './claude-runtime'

test('checks npm sha512 integrity', () => {
  const bytes = Buffer.from('claude')
  const good = `sha512-${createHash('sha512').update(bytes).digest('base64')}`
  assert.equal(matchesIntegrity(bytes, good), true)
  assert.equal(matchesIntegrity(Buffer.from('other'), good), false)
  assert.equal(matchesIntegrity(bytes, 'sha1-abc'), false)
})

test('compares versions numerically', () => {
  assert.equal(isNewer('2.1.322', '2.1.263'), true)
  assert.equal(isNewer('2.10.0', '2.9.9'), true)
  assert.equal(isNewer('2.1.263', '2.1.263'), false)
  assert.equal(isNewer('2.1.0', '2.1.263'), false)
})

test('picks the platform package', () => {
  assert.equal(platformPackage('darwin', 'arm64'), '@anthropic-ai/claude-agent-sdk-darwin-arm64')
  assert.throws(() => platformPackage('win32', 'ia32'))
})

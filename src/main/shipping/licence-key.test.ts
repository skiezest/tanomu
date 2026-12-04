import { generateKeyPairSync, sign } from 'node:crypto'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkLicenceKey, isExpired } from './licence-key'

const { publicKey, privateKey } = generateKeyPairSync('ed25519')
const pem = publicKey.export({ type: 'spki', format: 'pem' }).toString()

function issue(payload: object, key = privateKey): string {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url')
  return `${body}.${sign(null, Buffer.from(body, 'base64url'), key).toString('base64url')}`
}

const pro = { v: 1, id: 'lic_1', plan: 'pro', email: 'a@b.c', issuedAt: '2026-11-12T00:00:00Z' }

test('accepts a key signed by the licence server', () => {
  const result = checkLicenceKey(issue(pro), pem)
  assert.deepEqual(result, { ok: true, licence: pro })
})

test('tolerates whitespace from copying out of an email', () => {
  const key = issue(pro)
  assert.equal(checkLicenceKey(`  ${key.slice(0, 20)}\n${key.slice(20)} `, pem).ok, true)
})

test('rejects a key signed by anyone else', () => {
  const other = generateKeyPairSync('ed25519').privateKey
  assert.equal(checkLicenceKey(issue(pro, other), pem).ok, false)
})

test('rejects a payload edited after signing', () => {
  const [, signature] = issue(pro).split('.')
  const forged = Buffer.from(JSON.stringify({ ...pro, plan: 'pro', id: 'other' })).toString('base64url')
  assert.equal(checkLicenceKey(`${forged}.${signature}`, pem).ok, false)
})

test('rejects garbage and unknown payload versions', () => {
  assert.equal(checkLicenceKey('nope', pem).ok, false)
  assert.equal(checkLicenceKey(issue({ ...pro, v: 2 }), pem).ok, false)
})

test('expiry', () => {
  const at = new Date('2027-01-01T00:00:00Z')
  assert.equal(isExpired({ ...pro, v: 1, plan: 'pro' }, at), false)
  assert.equal(isExpired({ ...pro, v: 1, plan: 'pro', expiresAt: '2026-12-31T00:00:00Z' }, at), true)
  assert.equal(isExpired({ ...pro, v: 1, plan: 'pro', expiresAt: '2027-12-31T00:00:00Z' }, at), false)
})

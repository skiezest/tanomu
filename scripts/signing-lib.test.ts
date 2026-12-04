import assert from 'node:assert/strict'
import { test } from 'node:test'
import { certificateConfig, findSigningIdentity, pinsCertificate, signingPaths } from './signing-lib.mjs'

test('the signing keychain lives in ~/.tanomu-signing unless told otherwise', () => {
  assert.deepEqual(signingPaths('/Users/dana'), {
    dir: '/Users/dana/.tanomu-signing',
    keychain: '/Users/dana/.tanomu-signing/signing.keychain-db',
    backup: '/Users/dana/.tanomu-signing/Tanomu-signing.p12',
  })
  assert.equal(signingPaths('/Users/dana', { TANOMU_SIGNING_DIR: '/Volumes/Keys/tanomu' }).keychain, '/Volumes/Keys/tanomu/signing.keychain-db')
})

test('the certificate signs code and nothing else', () => {
  const config = certificateConfig()
  assert.match(config, /^CN = Tanomu$/m)
  assert.match(config, /extendedKeyUsage = critical, codeSigning/)
  assert.match(config, /basicConstraints = critical, CA:false/)
})

test('finds the identity by name, trusted or not', () => {
  const output = [
    '',
    'Policy: Code Signing',
    '  Matching identities',
    '  1) 52C984AE5183B846DF2A703CCEE34B0369F2A8F7 "Tanomu" (CSSMERR_TP_NOT_TRUSTED)',
    '  2) 1111111111111111111111111111111111111111 "Tanomu Test"',
    '     2 identities found',
    '',
    '  Valid identities only',
    '     0 valid identities found',
  ].join('\n')
  assert.equal(findSigningIdentity(output), '52C984AE5183B846DF2A703CCEE34B0369F2A8F7')
  assert.equal(findSigningIdentity(output, 'Tanomu Test'), '1111111111111111111111111111111111111111')
  assert.equal(findSigningIdentity(output, 'Someone else'), undefined)
})

test('checks the app is pinned to the certificate', () => {
  const sha1 = '52C984AE5183B846DF2A703CCEE34B0369F2A8F7'
  const requirement = 'designated => identifier "app.tanomu.desktop" and certificate leaf = H"52c984ae5183b846df2a703ccee34b0369f2a8f7"'
  assert.equal(pinsCertificate(requirement, sha1), true)
  assert.equal(pinsCertificate(requirement.replace('52c9', '0000'), sha1), false)
  assert.equal(pinsCertificate('designated => identifier "app.tanomu.desktop" and anchor apple generic', sha1), false)
})

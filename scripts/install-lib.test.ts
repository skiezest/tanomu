import { test } from 'node:test'
import assert from 'node:assert/strict'
import { codesignArgs, installTargets, previousOf, signingIdentity } from './install-lib.mjs'

const BOTH = `  1) FA09A196942DB8C9A081C62149E81FA8D03211E3 "Developer ID Application: Example Corp (ABCDE12345)"
  2) 11058A86C64268D724BF5503BC7FC7120ECEE0A8 "Apple Development: Sam Doe (78735837YR)"
     2 valid identities found`
const DEV_ONLY = `  1) 11058A86C64268D724BF5503BC7FC7120ECEE0A8 "Apple Development: Sam Doe (78735837YR)"
     1 valid identities found`

test('signs with the Developer ID when there is one, so installs and releases share a keychain answer', () => {
  assert.deepEqual(signingIdentity(BOTH), { hash: 'FA09A196942DB8C9A081C62149E81FA8D03211E3', name: 'Developer ID Application: Example Corp (ABCDE12345)' })
})

test('falls back to Apple Development, then to ad hoc', () => {
  assert.equal(signingIdentity(DEV_ONLY)?.hash, '11058A86C64268D724BF5503BC7FC7120ECEE0A8')
  assert.equal(signingIdentity('     0 valid identities found'), undefined)
  assert.equal(signingIdentity(''), undefined)
})

test('SCOP_SIGN_IDENTITY picks one, or "-" keeps ad hoc', () => {
  assert.equal(signingIdentity(BOTH, { SCOP_SIGN_IDENTITY: 'Apple Development' })?.hash, '11058A86C64268D724BF5503BC7FC7120ECEE0A8')
  assert.equal(signingIdentity(BOTH, { SCOP_SIGN_IDENTITY: '11058a86c64268d724bf5503bc7fc7120ecee0a8' })?.name, 'Apple Development: Sam Doe (78735837YR)')
  assert.equal(signingIdentity(BOTH, { SCOP_SIGN_IDENTITY: '-' }), undefined)
  assert.deepEqual(signingIdentity('', { SCOP_SIGN_IDENTITY: 'Some Other Cert' }), { hash: 'Some Other Cert', name: 'Some Other Cert' })
})

test('codesign arguments: certificate without timestamp or hardened runtime, else ad hoc', () => {
  assert.deepEqual(codesignArgs('/x/Scop.app', { hash: 'ABC' }), ['--force', '--deep', '--timestamp=none', '-s', 'ABC', '/x/Scop.app'])
  assert.deepEqual(codesignArgs('/x/Scop.app', undefined), ['--force', '--deep', '-s', '-', '/x/Scop.app'])
})

test('installs Tanomu.app and retires the Scop.app it replaces, whichever of the two --app names', () => {
  const built = '/Users/a/scop/dist/mac-arm64/Tanomu.app'
  const has = (...paths: string[]) => (path: string) => paths.includes(path)
  // A Scop from before the rename passes its own path from Settings › About › Install.
  assert.deepEqual(installTargets('/Applications/Scop.app', built, has('/Applications/Scop.app')), { app: '/Applications/Tanomu.app', retire: ['/Applications/Scop.app'] })
  // The new default, run from a task while Scop.app is still the installed app.
  assert.deepEqual(installTargets('/Applications/Tanomu.app', built, has('/Applications/Scop.app')), { app: '/Applications/Tanomu.app', retire: ['/Applications/Scop.app'] })
  // After the switch: nothing left to retire.
  assert.deepEqual(installTargets('/Applications/Tanomu.app', built, has('/Applications/Tanomu.app')), { app: '/Applications/Tanomu.app', retire: [] })
  assert.equal(previousOf('/Applications/Scop.app'), '/Applications/Scop (previous).app')
})

import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  DEFAULT_NOTARY_PROFILE,
  describeCredential,
  gatekeeperPasses,
  gatekeeperVerdict,
  missingFromAsar,
  notaryCredential,
  notarytoolArgs,
  packageManifests,
  parseArgs,
  signingAuthority,
  stapled,
  submissionStatus,
} from './team-mac-lib.mjs'

test('builds HEAD by default, or the one ref given', () => {
  assert.deepEqual(parseArgs([]), { ref: 'HEAD', skipNotarize: false, keep: false })
  assert.deepEqual(parseArgs(['main', '--keep']), { ref: 'main', skipNotarize: false, keep: true })
  assert.deepEqual(parseArgs(['--skip-notarize', 'f9a89d2']), { ref: 'f9a89d2', skipNotarize: true, keep: false })
  assert.throws(() => parseArgs(['main', 'ship']), /one branch/)
  assert.throws(() => parseArgs(['--notarize']), /Unknown option --notarize/)
})

test('notarizes with the team’s keychain profile when nothing else is set', () => {
  const credential = notaryCredential({})
  assert.deepEqual(credential, { kind: 'profile', profile: DEFAULT_NOTARY_PROFILE, keychain: undefined })
  assert.deepEqual(notarytoolArgs(credential), ['--keychain-profile', 'OpalDeveloperID'])
  assert.equal(describeCredential(credential), 'notarytool keychain profile "OpalDeveloperID"')
  const own = notaryCredential({ APPLE_KEYCHAIN_PROFILE: 'mine', APPLE_KEYCHAIN: '/k.keychain-db' })
  assert.deepEqual(notarytoolArgs(own), ['--keychain-profile', 'mine', '--keychain', '/k.keychain-db'])
})

test('prefers an Apple ID, then an API key, the way electron-builder reads them', () => {
  const apiKey = { APPLE_API_KEY: '/AuthKey_X.p8', APPLE_API_KEY_ID: 'X', APPLE_API_ISSUER: 'uuid' }
  const appleId = { APPLE_ID: 'a@b.c', APPLE_APP_SPECIFIC_PASSWORD: 'pw', APPLE_TEAM_ID: 'T' }
  assert.deepEqual(notarytoolArgs(notaryCredential({ ...apiKey, APPLE_KEYCHAIN_PROFILE: 'p' })), ['--key', '/AuthKey_X.p8', '--key-id', 'X', '--issuer', 'uuid'])
  assert.deepEqual(notarytoolArgs(notaryCredential({ ...apiKey, ...appleId })), ['--apple-id', 'a@b.c', '--password', 'pw', '--team-id', 'T'])
  assert.equal(describeCredential(notaryCredential(apiKey)), 'App Store Connect API key X')
  assert.ok(!describeCredential(notaryCredential(appleId)).includes('pw'), 'the log never shows the password')
})

test('stops on a half-set credential instead of falling back', () => {
  assert.deepEqual(notaryCredential({ APPLE_API_KEY: '/k.p8' }), { kind: 'incomplete', missing: ['APPLE_API_KEY_ID', 'APPLE_API_ISSUER'] })
  assert.deepEqual(notaryCredential({ APPLE_ID: 'a@b.c', APPLE_TEAM_ID: 'T' }), { kind: 'incomplete', missing: ['APPLE_APP_SPECIFIC_PASSWORD'] })
  assert.throws(() => notarytoolArgs({ kind: 'incomplete', missing: [] }), /No usable notarization credential/)
})

test('reads Gatekeeper’s verdict', () => {
  const notarized = '/x/Scop.app: accepted\nsource=Notarized Developer ID\norigin=Developer ID Application: Example Corp (ABCDE12345)'
  assert.deepEqual(gatekeeperVerdict(notarized), { accepted: true, source: 'Notarized Developer ID', notarized: true })
  const signedOnly = '/x/Scop.app: rejected\nsource=Unnotarized Developer ID\norigin=Developer ID Application: Example Corp (ABCDE12345)'
  assert.deepEqual(gatekeeperVerdict(signedOnly), { accepted: false, source: 'Unnotarized Developer ID', notarized: false })
  assert.equal(gatekeeperVerdict('/x/Scop.dmg: rejected\nsource=no usable signature').notarized, false)
  // A release must be notarized; a signed-only build (--skip-notarize) passes on its Developer ID alone.
  assert.ok(gatekeeperPasses(notarized, true))
  assert.ok(!gatekeeperPasses(signedOnly, true))
  assert.ok(gatekeeperPasses(signedOnly, false))
  assert.ok(!gatekeeperPasses('/x/Scop.app: rejected\nsource=no usable signature', false))
})

test('reads stapler, codesign and notarytool', () => {
  assert.ok(stapled('Processing: /x/Scop.dmg\nThe validate action worked!'))
  assert.ok(!stapled('Processing: /x/Scop.app\nScop.app does not have a ticket stapled to it.'))
  const details = 'Identifier=app.scop.desktop\nAuthority=Developer ID Application: Example Corp (ABCDE12345)\nAuthority=Developer ID Certification Authority\nAuthority=Apple Root CA'
  assert.equal(signingAuthority(details), 'Developer ID Application: Example Corp (ABCDE12345)')
  assert.equal(signingAuthority('Signature=adhoc'), undefined)
  assert.deepEqual(submissionStatus('{"id":"abc","status":"Accepted","message":"Processing complete"}'), { id: 'abc', status: 'Accepted' })
  assert.deepEqual(submissionStatus('Error: HTTP status code: 401'), { id: undefined, status: undefined })
})

test('finds the dependencies that didn’t make it into app.asar', () => {
  // `npm ls --omit=dev --all --json`, cut down: electron-updater keeps its own semver nested.
  const tree = {
    dependencies: {
      'electron-updater': { version: '6.8.11', dependencies: { semver: { version: '7.7.4' }, 'builder-util-runtime': { version: '9.5.1' } } },
      '@modelcontextprotocol/sdk': { version: '1.29.0', dependencies: { ajv: { version: '8.20.0' } } },
      express: { version: '5.3.0', dependencies: { 'mime-types': { version: '3.0.2' }, ajv: { version: '8.20.0' } } },
      // An optional peer npm lists; electron-builder leaves type packages and what only they need out.
      '@types/react': { version: '19.3.0', dependencies: { csstype: { version: '3.2.3' } } },
    },
  }
  const shipped = (entries: string[]) => {
    const map = new Map<string, Set<string>>()
    for (const entry of entries) {
      const at = entry.lastIndexOf('@')
      map.set(entry.slice(0, at), (map.get(entry.slice(0, at)) ?? new Set()).add(entry.slice(at + 1)))
    }
    return map
  }
  // electron-builder hoists the nested copies (semver 7.7.4, mime-types 3.0.2) to the top: all there.
  const full = shipped(['electron-updater@6.8.11', 'semver@7.7.4', 'builder-util-runtime@9.5.1', '@modelcontextprotocol/sdk@1.29.0', 'ajv@8.20.0', 'express@5.3.0', 'mime-types@3.0.2'])
  assert.deepEqual(missingFromAsar(tree, full), [])
  // The wrong version is as good as missing; so is a package left out.
  const broken = shipped(['electron-updater@6.8.11', 'semver@7.8.6', '@modelcontextprotocol/sdk@1.29.0', 'ajv@8.20.0', 'express@5.3.0', 'mime-types@3.0.2'])
  assert.deepEqual(missingFromAsar(tree, broken), ['semver@7.7.4', 'builder-util-runtime@9.5.1'])
})

test('reads only the package roots from an asar listing', () => {
  const entries = [
    '/package.json',
    '/node_modules/ajv',
    '/node_modules/ajv/package.json',
    '/node_modules/ajv/dist/package.json',
    '/node_modules/@modelcontextprotocol/sdk/package.json',
    '/node_modules/@modelcontextprotocol/sdk/dist/esm/package.json',
    '/node_modules/foo/node_modules/semver/package.json',
    '/node_modules/foo/node_modules/@scope/bar/package.json',
  ]
  assert.deepEqual(packageManifests(entries), [
    'node_modules/ajv/package.json',
    'node_modules/@modelcontextprotocol/sdk/package.json',
    'node_modules/foo/node_modules/semver/package.json',
    'node_modules/foo/node_modules/@scope/bar/package.json',
  ])
})

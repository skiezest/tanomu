/*
 * A build to hand to teammates directly (AirDrop, Slack, a shared drive): signed with the
 * Developer ID in the login keychain and the hardened runtime, as a .dmg and a .zip, with no
 * update feed baked in. Run it through `npm run team:mac` (scripts/team-mac.mjs), which builds in
 * a clean checkout, picks the notarization credential, signs, notarizes and staples the dmg too,
 * and checks the result with Gatekeeper.
 *
 * The app is notarized when electron-builder finds a credential in the environment: APPLE_ID +
 * APPLE_APP_SPECIFIC_PASSWORD + APPLE_TEAM_ID, APPLE_API_KEY + APPLE_API_KEY_ID + APPLE_API_ISSUER,
 * or APPLE_KEYCHAIN_PROFILE. SCOP_SKIP_NOTARIZE=1 turns it off.
 */
const base = require('./package.json').build

const env = process.env
const { identity: _unsigned, target: _dirOnly, ...mac } = base.mac
const hasCredential = Boolean(
  (env.APPLE_ID && env.APPLE_APP_SPECIFIC_PASSWORD && env.APPLE_TEAM_ID) ||
    (env.APPLE_API_KEY && env.APPLE_API_KEY_ID && env.APPLE_API_ISSUER) ||
    env.APPLE_KEYCHAIN_PROFILE,
)
// The version number stays 0.1.0 between team builds; the commit in the file name tells them apart.
const commit = env.SCOP_BUILD_COMMIT ? `-${env.SCOP_BUILD_COMMIT}` : ''

module.exports = {
  ...base,
  directories: { ...base.directories, output: 'dist-team' },
  mac: {
    ...mac,
    target: [
      { target: 'dmg', arch: ['arm64'] },
      { target: 'zip', arch: ['arm64'] },
    ],
    minimumSystemVersion: '14.0',
    hardenedRuntime: true,
    gatekeeperAssess: false,
    entitlements: 'build/entitlements.mac.plist',
    entitlementsInherit: 'build/entitlements.mac.plist',
    notarize: hasCredential && env.SCOP_SKIP_NOTARIZE !== '1',
  },
  dmg: { writeUpdateInfo: false },
  artifactName: '${productName}-${version}' + commit + '-${arch}.${ext}',
  publish: null,
}

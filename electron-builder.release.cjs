/*
 * The build that goes to everyone: signed with Tanomu's own certificate (scripts/signing-identity.mjs,
 * by the afterPack hook scripts/self-sign.cjs), packaged as a .dmg to download and a .zip that
 * installed copies update from. No Apple Developer ID, so no notarization: a fresh download is opened
 * once with Open Anyway in System Settings › Privacy & Security. Run it through `npm run release`
 * (scripts/release-mac.mjs), which builds in a clean checkout, sets the version, signs the dmg too,
 * checks every signature and publishes the feed. `npm run dist:mac` stays the unsigned local build.
 *
 *   SCOP_UPDATE_URL     the feed's address, baked into the app's app-update.yml (required)
 *   TANOMU_SIGNING_IDENTITY, TANOMU_SIGNING_KEYCHAIN   the certificate's SHA-1 and its unlocked keychain
 *   SCOP_PRODUCT_NAME   another app name, for test releases (scripts/update-e2e.mjs): its own bundle id,
 *                       data folder and update cache, so a test copy never meets the real Tanomu
 *   SCOP_ARCH           universal (default: Apple silicon and Intel in one app), arm64 or x64
 *   MAIN_VITE_LICENCE_PUBLIC_KEY   optional; turns on licence keys
 *
 * See RELEASING.md for the whole routine.
 */
const base = require('./package.json').build

const env = process.env
const feed = env.SCOP_UPDATE_URL
if (!feed) throw new Error('Set SCOP_UPDATE_URL to the address the release feed is served from (npm run release sets it from release.config.json)')

const name = env.SCOP_PRODUCT_NAME || base.productName
const test = name !== base.productName
// One universal app by default (RELEASE_ARCH in scripts/release-lib.mjs). The Swift helpers are
// built fat for it (SCOP_UNIVERSAL=1), so both halves carry the same files and merge cleanly.
const arch = env.SCOP_ARCH || 'universal'
// File names without spaces, so feed URLs need no escaping.
const fileName = name.replace(/\s+/g, '')

const { identity: _unsigned, target: _dirOnly, ...mac } = base.mac

module.exports = {
  ...base,
  productName: name,
  appId: test ? `${base.appId}.${fileName.toLowerCase()}` : base.appId,
  // app.getName() reads productName from the packaged package.json: it names the data and log folders.
  // The package name names the update cache (~/Library/Caches/<name>-updater), so a test copy gets its own.
  extraMetadata: test ? { productName: name, name: fileName.toLowerCase() } : undefined,
  directories: { ...base.directories, output: 'dist-release' },
  mac: {
    ...mac,
    target: [
      { target: 'dmg', arch: [arch] },
      { target: 'zip', arch: [arch] },
    ],
    minimumSystemVersion: '14.0',
    // electron-builder signs nothing (it only signs with certificates macOS trusts); the afterPack
    // hook signs the app with Tanomu's own certificate before the dmg and zip are made.
    identity: null,
    hardenedRuntime: false,
    notarize: false,
    // The helpers are already fat (both architectures), so they're the same file in both halves;
    // @electron/universal refuses identical Mach-O files unless they're listed here.
    ...(arch === 'universal' ? { x64ArchFiles: 'Contents/Resources/bin/**' } : {}),
  },
  afterPack: 'scripts/self-sign.cjs',
  dmg: { writeUpdateInfo: false },
  // Names stay stable across versions apart from the number.
  artifactName: `${fileName}-\${version}-\${arch}.\${ext}`,
  publish: [{ provider: 'generic', url: feed }],
}

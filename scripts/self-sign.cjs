/*
 * electron-builder's afterPack hook for releases (electron-builder.release.cjs): signs the app with
 * Tanomu's own certificate (scripts/signing-identity.mjs) before the dmg and zip are made from it.
 * electron-builder only signs with certificates macOS trusts, and this one is self-signed, so it
 * signs nothing itself (identity: null) and this hook does, with @electron/osx-sign.
 *
 *   TANOMU_SIGNING_IDENTITY   the certificate's SHA-1 (scripts/release-mac.mjs sets both)
 *   TANOMU_SIGNING_KEYCHAIN   the keychain it's in, unlocked
 */
const { join } = require('node:path')

module.exports = async function selfSign(context) {
  if (context.electronPlatformName !== 'darwin') return
  // A universal build packs each architecture into a "-temp" folder, then merges them: only the merged app is signed.
  if (context.appOutDir.endsWith('-temp')) return
  const identity = process.env.TANOMU_SIGNING_IDENTITY
  const keychain = process.env.TANOMU_SIGNING_KEYCHAIN
  if (!identity || !keychain) throw new Error('Set TANOMU_SIGNING_IDENTITY and TANOMU_SIGNING_KEYCHAIN (npm run release does).')
  const { signAsync } = require('@electron/osx-sign')
  const app = join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`)
  const entitlements = join(context.packager.projectDir ?? process.cwd(), 'build', 'entitlements.mac.plist')
  await signAsync({
    app,
    identity,
    identityValidation: false,
    keychain,
    platform: 'darwin',
    type: 'distribution',
    preAutoEntitlements: false,
    // No hardened runtime and no timestamp: both are for notarization, which needs a Developer ID.
    optionsForFile: () => ({ entitlements, hardenedRuntime: false, timestamp: 'none' }),
  })
}

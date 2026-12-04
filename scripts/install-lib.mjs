// The decisions behind scripts/install-tanomu.mjs, as plain functions so they can be tested
// (install-lib.test.ts). Nothing here runs a command or touches the disk.

import { basename, dirname, join } from 'node:path'

/**
 * The identity to sign an installed build with, from `security find-identity -v -p codesigning`.
 *
 * Why not ad hoc: the keychain remembers "Always Allow" for an app by its designated requirement.
 * An ad-hoc build's requirement is the hash of its own code (`cdhash H"…"`), so every new build is a
 * stranger to the keychain and macOS asks for the "Tanomu Safe Storage" key (or "Scop Safe Storage", for data from before the rename) again, every install.
 * A certificate's requirement names the team (Developer ID) or the developer (Apple Development),
 * which stays the same from build to build, so the answer sticks.
 *
 * Developer ID first: release builds are signed with it too (scripts/team-mac.mjs), so a local
 * install and a release share one keychain answer. `SCOP_SIGN_IDENTITY` overrides the choice
 * ("-" keeps ad hoc). Without either certificate, ad hoc (returns undefined).
 * @param {string} findIdentityOutput
 * @param {Record<string, string | undefined>} [env]
 * @returns {{ hash: string, name: string } | undefined}
 */
export function signingIdentity(findIdentityOutput, env = {}) {
  const identities = [...findIdentityOutput.matchAll(/^\s*\d+\)\s+([0-9A-F]{40})\s+"([^"]+)"/gim)].map(([, hash, name]) => ({ hash, name }))
  const wanted = env.SCOP_SIGN_IDENTITY?.trim()
  if (wanted === '-') return undefined
  if (wanted) return identities.find(({ hash, name }) => hash === wanted.toUpperCase() || name.includes(wanted)) ?? { hash: wanted, name: wanted }
  return identities.find(({ name }) => name.startsWith('Developer ID Application:')) ?? identities.find(({ name }) => name.startsWith('Apple Development:'))
}

/**
 * codesign's arguments for the built app. With a certificate: no secure timestamp (that needs the
 * network, and only notarization wants it) and no hardened runtime (a local build has no entitlements
 * file of its own to go with it).
 * @param {string} app
 * @param {{ hash: string } | undefined} identity
 */
export function codesignArgs(app, identity) {
  return identity ? ['--force', '--deep', '--timestamp=none', '-s', identity.hash, app] : ['--force', '--deep', '-s', '-', app]
}

/** Tanomu's name before SCP-83. An install retires a Scop.app it finds. */
export const OLD_BUNDLE = 'Scop.app'

/**
 * Where a build goes and which bundles it replaces. The installed bundle is named after the build (Tanomu.app), so
 * `--app /Applications/Scop.app`, which a Scop from before the rename passes from its Install button, installs
 * Tanomu.app next to it and retires Scop.app. A Scop.app beside the target is retired too.
 * @param {string} requested the --app path
 * @param {string} built the built bundle's path
 * @param {(path: string) => boolean} exists
 * @returns {{ app: string, retire: string[] }}
 */
export function installTargets(requested, built, exists) {
  const dir = dirname(requested)
  const app = join(dir, basename(built))
  const retire = [...new Set([requested, join(dir, OLD_BUNDLE)])].filter((path) => path !== app && exists(path))
  return { app, retire }
}

/**
 * The rollback copies an install leaves: the replaced bundle as "<name> (previous).app". Once Tanomu has one of
 * its own, the "Scop (previous).app" from the switch is stale.
 * @param {string} app
 */
export function previousOf(app) {
  return app.replace(/\.app$/, ' (previous).app')
}

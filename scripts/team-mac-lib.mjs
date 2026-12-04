// The decisions behind scripts/team-mac.mjs, as plain functions so they can be tested
// (team-mac-lib.test.ts). Nothing here runs a command or touches the disk.
/** The notarytool keychain profile the team saved with `xcrun notarytool store-credentials`. */
export const DEFAULT_NOTARY_PROFILE = 'OpalDeveloperID'

/**
 * npm run team:mac [-- <ref>] [--skip-notarize] [--keep]
 * @param {string[]} argv
 */
export function parseArgs(argv) {
  const unknown = argv.filter((arg) => arg.startsWith('-') && arg !== '--skip-notarize' && arg !== '--keep')
  if (unknown.length) throw new Error(`Unknown option ${unknown.join(', ')}. Use: npm run team:mac -- [<branch, tag or commit>] [--skip-notarize] [--keep]`)
  const refs = argv.filter((arg) => !arg.startsWith('-'))
  if (refs.length > 1) throw new Error(`Give one branch, tag or commit to build, not ${refs.join(' and ')}`)
  return { ref: refs[0] ?? 'HEAD', skipNotarize: argv.includes('--skip-notarize'), keep: argv.includes('--keep') }
}

/**
 * Which credential notarizes, read in electron-builder's own order (Apple ID, then API key, then
 * keychain profile). Without any, the team's saved profile. A half-set Apple ID or API key is an
 * error here, before the build, rather than from electron-builder ten minutes into it.
 * @param {Record<string, string | undefined>} env
 */
export function notaryCredential(env) {
  const appleId = ['APPLE_ID', 'APPLE_APP_SPECIFIC_PASSWORD', 'APPLE_TEAM_ID']
  const apiKey = ['APPLE_API_KEY', 'APPLE_API_KEY_ID', 'APPLE_API_ISSUER']
  const missing = (names) => names.filter((name) => !env[name])
  if (appleId.some((name) => env[name])) {
    if (missing(appleId).length) return { kind: 'incomplete', missing: missing(appleId) }
    return { kind: 'apple-id', appleId: env.APPLE_ID, password: env.APPLE_APP_SPECIFIC_PASSWORD, teamId: env.APPLE_TEAM_ID }
  }
  if (apiKey.some((name) => env[name])) {
    if (missing(apiKey).length) return { kind: 'incomplete', missing: missing(apiKey) }
    return { kind: 'api-key', key: env.APPLE_API_KEY, keyId: env.APPLE_API_KEY_ID, issuer: env.APPLE_API_ISSUER }
  }
  return { kind: 'profile', profile: env.APPLE_KEYCHAIN_PROFILE || DEFAULT_NOTARY_PROFILE, keychain: env.APPLE_KEYCHAIN || undefined }
}

/** The arguments that hand a credential to `xcrun notarytool`. */
export function notarytoolArgs(credential) {
  switch (credential.kind) {
    case 'apple-id':
      return ['--apple-id', credential.appleId, '--password', credential.password, '--team-id', credential.teamId]
    case 'api-key':
      return ['--key', credential.key, '--key-id', credential.keyId, '--issuer', credential.issuer]
    case 'profile':
      return ['--keychain-profile', credential.profile, ...(credential.keychain ? ['--keychain', credential.keychain] : [])]
    default:
      throw new Error(`No usable notarization credential (${credential.kind})`)
  }
}

/** A credential described for the log, without its secret. */
export function describeCredential(credential) {
  if (credential.kind === 'apple-id') return `Apple ID ${credential.appleId}`
  if (credential.kind === 'api-key') return `App Store Connect API key ${credential.keyId}`
  if (credential.kind === 'profile') return `notarytool keychain profile "${credential.profile}"`
  return 'none'
}

/**
 * What `spctl --assess -vv` said: accepted or rejected, and on what grounds
 * ("Notarized Developer ID", "Unnotarized Developer ID", "no usable signature"…).
 * @param {string} output stdout and stderr together; spctl writes its verdict to stderr
 */
export function gatekeeperVerdict(output) {
  const accepted = /: accepted$/m.test(output)
  const source = output.match(/^source=(.+)$/m)?.[1]?.trim()
  return { accepted, source, notarized: accepted && source === 'Notarized Developer ID' }
}

/**
 * Whether `spctl --assess -vv` says what a build should: notarized and accepted for a release, or
 * for a signed-only build (--skip-notarize) signed by a Developer ID, which Gatekeeper reports as
 * "Unnotarized Developer ID" while it rejects it. An ad-hoc or broken signature fails either way.
 */
export function gatekeeperPasses(output, notarized) {
  const verdict = gatekeeperVerdict(output)
  if (notarized) return verdict.notarized
  return verdict.source === 'Notarized Developer ID' || verdict.source === 'Unnotarized Developer ID'
}

/** Whether `xcrun stapler validate` found a ticket. */
export function stapled(output) {
  return /The validate action worked!/.test(output)
}

/** The Developer ID that signed a bundle, from `codesign -dvv`'s first Authority line. */
export function signingAuthority(output) {
  return output.match(/^Authority=(Developer ID Application: .+)$/m)?.[1]?.trim()
}

/** The `status` of `xcrun notarytool submit --wait --output-format json`: "Accepted", "Invalid"… */
export function submissionStatus(json) {
  try {
    const parsed = JSON.parse(json)
    return { id: parsed.id, status: parsed.status }
  } catch {
    return { id: undefined, status: undefined }
  }
}

/**
 * The production packages the app needs but its app.asar lacks, as `name@version`. An empty list
 * means every dependency, and every dependency's dependency, shipped.
 *
 * It compares packages, not paths: electron-builder packs a flattened production-only tree, so a
 * nested copy (electron-updater's own semver under node_modules/electron-updater/node_modules) can
 * ship at the top level once the dev-only copy that sat there is left out. Type packages (`@types/…`,
 * which npm lists when a dependency names them as optional peers) and what only they pull in are
 * skipped: nothing runs them.
 * @param {{ dependencies?: Record<string, any> }} tree `npm ls --omit=dev --all --json`
 * @param {Map<string, Set<string>>} shipped every package in app.asar: name → the versions of it there
 */
export function missingFromAsar(tree, shipped) {
  const missing = new Set()
  const seen = new Set()
  const visit = (dependencies = {}) => {
    for (const [name, info] of Object.entries(dependencies)) {
      if (name.startsWith('@types/') || !info?.version) continue
      const id = `${name}@${info.version}`
      if (seen.has(id)) continue
      seen.add(id)
      if (!shipped.get(name)?.has(info.version)) missing.add(id)
      visit(info.dependencies)
    }
  }
  visit(tree.dependencies)
  return [...missing]
}

/**
 * The package roots in an `asar list`: "/node_modules/ajv/package.json" and
 * "/node_modules/@scope/pkg/package.json", never a package.json deeper inside a package.
 * @param {string[]} asarEntries
 * @returns {string[]} the package.json paths, without the leading slash
 */
export function packageManifests(asarEntries) {
  return asarEntries
    .map((entry) => entry.trim())
    .filter((entry) => {
      if (!entry.includes('/node_modules/')) return false
      const parts = entry.split('/node_modules/').pop().split('/')
      return parts.at(-1) === 'package.json' && parts.length === (parts[0].startsWith('@') ? 3 : 2)
    })
    .map((entry) => entry.slice(1))
}

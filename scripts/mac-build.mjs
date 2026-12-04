// The signed Mac build both scripts/team-mac.mjs (a build to hand to teammates, with a Developer
// ID) and scripts/release-mac.mjs (a release for the update feed, with Tanomu's own certificate)
// make: a clean checkout of a commit, electron-builder with a config, a signed dmg, and a check of
// every signature.
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, lstatSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describeCredential, gatekeeperPasses, missingFromAsar, notaryCredential, notarytoolArgs, packageManifests, signingAuthority, stapled, submissionStatus } from './team-mac-lib.mjs'
import { pinsCertificate } from './signing-lib.mjs'

export const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
export const say = (text) => console.log(`› ${text}`)
/** Stops the build with a message; the temporary checkout is still cleaned up. */
export const fail = (text) => {
  throw new Error(text)
}
/** Runs a command with its output on the terminal; throws when it fails. */
export const sh = (command, args, options = {}) => execFileSync(command, args, { stdio: 'inherit', cwd: root, ...options })
/** Runs a command and returns what it printed, stdout and stderr together, whatever its exit code. */
export const capture = (command, args, options = {}) => {
  const result = spawnSync(command, args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...options })
  return { ok: result.status === 0, output: `${result.stdout ?? ''}${result.stderr ?? ''}`.trim(), stdout: result.stdout ?? '' }
}
export const git = (...args) => capture('git', args).stdout.trim()

/** The commit a branch, tag or commit names, or a failure that says so. */
export function resolveCommit(ref) {
  const commit = git('rev-parse', '--verify', '--quiet', `${ref}^{commit}`)
  if (!commit) fail(`${ref} isn't a branch, tag or commit here.`)
  return { commit, short: git('rev-parse', '--short', commit) }
}

/**
 * Everything that can fail without building, checked first: a build takes minutes. Returns the
 * notarization credential, or undefined with `skipNotarize`.
 */
export function preflightSigning({ skipNotarize }) {
  if (process.platform !== 'darwin') fail('A Mac build needs a Mac.')
  if (!/Developer ID Application:/.test(capture('security', ['find-identity', '-v', '-p', 'codesigning']).output)) {
    fail('No "Developer ID Application" certificate in the keychain. Add it in Xcode › Settings › Accounts › Manage Certificates.')
  }
  const credential = skipNotarize ? undefined : notaryCredential(process.env)
  if (credential?.kind === 'incomplete') fail(`Set ${credential.missing.join(', ')} as well, or none of them.`)
  if (credential) {
    say(`Checking the ${describeCredential(credential)} with Apple`)
    const check = capture('xcrun', ['notarytool', 'history', ...notarytoolArgs(credential)])
    if (!check.ok) {
      fail(
        `Apple's notary service didn't accept the ${describeCredential(credential)}:\n${check.output}\n` +
          'Save the team key once with `xcrun notarytool store-credentials OpalDeveloperID --key <AuthKey.p8> --key-id <id> --issuer <uuid>`, ' +
          'or pass --skip-notarize for a build that has to be opened through Privacy & Security.',
      )
    }
  }
  return credential
}

/**
 * Runs `build(work)` in a temporary checkout of `commit`, never in this folder, for two reasons:
 * only committed code ships, and that checkout gets a real node_modules. An agent's worktree links
 * node_modules to the main checkout's, and electron-builder then leaves every dependency's own
 * dependencies out of the app (1,800 files in app.asar instead of 5,600), so it can't start.
 */
export async function inCheckout({ commit, label, keep, prefix }, build) {
  // The real path (/private/var/…), as codesign and spctl print it, so reports can shorten it to <build>.
  const work = realpathSync(mkdtempSync(join(tmpdir(), prefix)))
  say(`Checking out ${label} in ${work}`)
  sh('git', ['worktree', 'add', '--detach', work, commit])
  try {
    installDependencies(work)
    return await build(work)
  } finally {
    if (keep) say(`Kept the checkout at ${work}`)
    else {
      capture('git', ['worktree', 'remove', '--force', work])
      rmSync(work, { recursive: true, force: true })
      capture('git', ['worktree', 'prune'])
    }
  }
}

/**
 * The main checkout's node_modules when the lockfiles match: an APFS clone, so seconds and no
 * network. Otherwise a clean `npm ci`.
 */
function installDependencies(work) {
  const main = resolve(git('rev-parse', '--path-format=absolute', '--git-common-dir'), '..')
  const modules = join(main, 'node_modules')
  const sameLock =
    existsSync(join(main, 'package-lock.json')) &&
    readFileSync(join(main, 'package-lock.json'), 'utf8') === readFileSync(join(work, 'package-lock.json'), 'utf8')
  if (sameLock && existsSync(modules) && !lstatSync(modules).isSymbolicLink()) {
    say(`Cloning ${modules} (same package-lock.json)`)
    sh('cp', ['-Rc', modules, join(work, 'node_modules')])
  } else {
    say('Installing dependencies (npm ci)')
    sh('npm', ['ci'], { cwd: work })
  }
}

/**
 * Builds, packages with electron-builder's `config`, signs and checks the app and the dmg. With a
 * Developer ID (team builds) and a credential, notarizes both; with `selfSigned` (releases: the
 * identity from scripts/signing-identity.mjs) the config's afterPack hook signs with that.
 * Returns where electron-builder put everything and the verification report.
 * @param {{ work: string, config: string, output: string, credential?: any, selfSigned?: { name: string, sha1: string, keychain: string }, env?: Record<string, string>, appName?: string }} options
 */
export function buildAndSign({ work, config, output, credential, selfSigned, env: extraEnv = {}, appName = 'Tanomu' }) {
  const env = { ...process.env, ...extraEnv, SCOP_SKIP_NOTARIZE: credential ? '0' : '1' }
  if (selfSigned) Object.assign(env, { TANOMU_SIGNING_IDENTITY: selfSigned.sha1, TANOMU_SIGNING_KEYCHAIN: selfSigned.keychain })
  say('Building')
  sh('npm', ['run', 'build'], { cwd: work, env })

  say(credential ? 'Packaging, signing and notarizing the app (notarizing takes a few minutes)' : selfSigned ? `Packaging the app and signing it as "${selfSigned.name}"` : 'Packaging and signing the app')
  if (credential?.kind === 'profile') {
    env.APPLE_KEYCHAIN_PROFILE = credential.profile
    if (credential.keychain) env.APPLE_KEYCHAIN = credential.keychain
  }
  sh(join(work, 'node_modules', '.bin', 'electron-builder'), ['--mac', '--config', config, '--publish', 'never'], { cwd: work, env })

  const built = join(work, output)
  // mac-arm64 or mac-universal, whichever the config built.
  const app = join(built, findArtifact(built, '', (name) => name.startsWith('mac')), `${appName}.app`)
  const dmg = findArtifact(built, '.dmg')
  const zip = findArtifact(built, '.zip')

  say('Checking every dependency made it into the app')
  checkDependencies(work, app)

  if (selfSigned) {
    say(`Signing the dmg as "${selfSigned.name}"`)
    sh('codesign', ['--sign', selfSigned.sha1, '--keychain', selfSigned.keychain, '--timestamp=none', dmg])
  } else {
    const authority = signingAuthority(capture('codesign', ['-dvv', app]).output)
    if (!authority) fail('The app came out without a Developer ID signature.')
    say(`Signing the dmg as ${authority}`)
    sh('codesign', ['--sign', authority, '--timestamp', dmg])
  }
  if (credential) {
    say('Notarizing the dmg (a few minutes more)')
    const submitted = capture('xcrun', ['notarytool', 'submit', dmg, ...notarytoolArgs(credential), '--wait', '--output-format', 'json'])
    const { id, status } = submissionStatus(submitted.stdout)
    if (status !== 'Accepted') {
      const log = id ? capture('xcrun', ['notarytool', 'log', id, ...notarytoolArgs(credential)]).output : submitted.output
      fail(`Apple didn't accept the dmg (${status ?? 'no answer'}):\n${log}`)
    }
    say('Stapling the ticket to the dmg')
    sh('xcrun', ['stapler', 'staple', dmg])
  }

  say(selfSigned ? 'Checking signatures' : 'Checking signatures, Gatekeeper and tickets')
  const report = verify({ work, app, appName, zip, dmg, notarized: Boolean(credential), selfSigned })
  return { built, app, dmg, zip, report }
}

function findArtifact(dir, extension, match = (name) => name.endsWith(extension)) {
  const found = readdirSync(dir).filter(match)
  if (found.length !== 1) fail(`Expected one ${extension || 'app folder'} in ${dir}, found ${found.length ? found.join(', ') : 'none'}`)
  return extension ? join(dir, found[0]) : found[0]
}

/** Fails when app.asar lacks a production package (at the version installed) the checkout has. */
function checkDependencies(work, app) {
  const archive = join(app, 'Contents', 'Resources', 'app.asar')
  const asar = createRequire(join(work, 'package.json'))('@electron/asar')
  const shipped = new Map()
  for (const manifest of packageManifests(asar.listPackage(archive))) {
    const { name, version } = JSON.parse(asar.extractFile(archive, manifest).toString('utf8'))
    if (name && version) shipped.set(name, (shipped.get(name) ?? new Set()).add(version))
  }
  const listed = capture('npm', ['ls', '--omit=dev', '--all', '--json'], { cwd: work })
  let tree
  try {
    tree = JSON.parse(listed.stdout)
  } catch {
    fail(`Couldn't list the production packages:\n${listed.output}`)
  }
  const missing = missingFromAsar(tree, shipped)
  if (missing.length) fail(`app.asar is missing ${missing.length} packages, among them ${missing.slice(0, 5).join(', ')}`)
}

/**
 * Runs each check on the app, on the app inside the zip and on the dmg, and keeps what each tool said.
 * A self-signed build is checked for an intact signature that pins its certificate (what lets
 * installed copies take it as an update); Gatekeeper rejects it until Open Anyway, so it isn't asked.
 */
function verify({ work, app, appName, zip, dmg, notarized, selfSigned }) {
  const unzipped = realpathSync(mkdtempSync(join(tmpdir(), 'scop-build-zip-')))
  try {
    sh('ditto', ['-x', '-k', zip, unzipped])
    const zippedApp = join(unzipped, `${appName}.app`)
    const checks = []
    /** `passes` decides from the output; without one the command has to succeed. */
    const check = (title, command, args, passes = () => true, exitMatters = true) => {
      const result = capture(command, args)
      checks.push({ title, command: [command, ...args].join(' '), output: result.output, ok: (result.ok || !exitMatters) && passes(result.output) })
    }
    // Gatekeeper rejects a build that isn't notarized (spctl fails), so a signed-only build passes when
    // the rejection names its Developer ID: the signature is intact, only the ticket is missing.
    const gatekeeper = (out) => gatekeeperPasses(out, notarized)
    for (const [label, bundle] of [['app', app], ['app in the zip', zippedApp]]) {
      check(`Signature (${label})`, 'codesign', ['--verify', '--deep', '--strict', '--verbose=2', bundle])
      if (selfSigned) {
        check(`Pinned to "${selfSigned.name}" (${label})`, 'codesign', ['-d', '-r-', bundle], (out) => pinsCertificate(out, selfSigned.sha1))
        continue
      }
      check(`Gatekeeper (${label})`, 'spctl', ['--assess', '--type', 'execute', '-vv', bundle], gatekeeper, notarized)
      if (notarized) check(`Stapled ticket (${label})`, 'xcrun', ['stapler', 'validate', bundle], stapled)
    }
    if (selfSigned) check('Signature (dmg)', 'codesign', ['--verify', '--verbose=2', dmg])
    else check('Gatekeeper (dmg)', 'spctl', ['--assess', '--type', 'open', '--context', 'context:primary-signature', '-vv', dmg], gatekeeper, notarized)
    if (notarized) check('Stapled ticket (dmg)', 'xcrun', ['stapler', 'validate', dmg], stapled)
    const text = checks
      .map((c) => `${c.ok ? '✓' : '✗'} ${c.title}\n  $ ${c.command.replaceAll(work, '<build>').replaceAll(unzipped, '<unzipped>')}\n${indent(c.output.replaceAll(work, '<build>').replaceAll(unzipped, '<unzipped>'))}`)
      .join('\n\n')
    return { ok: checks.every((c) => c.ok), text }
  } finally {
    rmSync(unzipped, { recursive: true, force: true })
  }
}

function indent(text) {
  return text
    .split('\n')
    .map((line) => `    ${line}`)
    .join('\n')
}

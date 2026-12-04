#!/usr/bin/env node
/**
 * The certificate Tanomu's releases are signed with (scripts/signing-lib.mjs says why it isn't an
 * Apple Developer ID).
 *
 *   npm run signing:create              make it once on this Mac: a self-signed code-signing
 *                                       certificate named "Tanomu" in a keychain of its own
 *                                       (~/.tanomu-signing/signing.keychain-db), with a .p12 backup
 *                                       next to it; both are locked with one password, kept in the
 *                                       login keychain as "Tanomu release signing"
 *   npm run signing:create -- --check   say whether it's here, and which certificate it is
 *
 * Keep the backup and its password somewhere safe, like a password manager: installed copies only
 * take updates signed with this certificate, so without it everyone has to download Tanomu again.
 * To release from another Mac, copy ~/.tanomu-signing there and add the password to its login
 * keychain under the same name (RELEASING.md).
 */
import { randomBytes } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { capture, fail, say } from './mac-build.mjs'
import { certificateConfig, findSigningIdentity, PASSWORD_ACCOUNT, PASSWORD_SERVICE, SIGNING_NAME, signingPaths } from './signing-lib.mjs'

/**
 * The release signing identity, its keychain unlocked for codesign: what scripts/release-mac.mjs
 * signs with. Fails with what to do when this Mac doesn't have it.
 */
export function releaseSigning(env = process.env) {
  if (process.platform !== 'darwin') fail('A Mac build needs a Mac.')
  const { keychain } = signingPaths(homedir(), env)
  if (!existsSync(keychain)) fail(`This Mac has no release signing certificate (${keychain}). Make it once with: npm run signing:create`)
  const password = storedPassword()
  run('security', ['unlock-keychain', '-p', password, keychain], 'Couldn’t unlock the signing keychain')
  const sha1 = findSigningIdentity(capture('security', ['find-identity', '-p', 'codesigning', keychain]).output)
  if (!sha1) fail(`The signing keychain ${keychain} has no "${SIGNING_NAME}" certificate.`)
  return { name: SIGNING_NAME, sha1, keychain }
}

function storedPassword() {
  const found = capture('security', ['find-generic-password', '-s', PASSWORD_SERVICE, '-a', PASSWORD_ACCOUNT, '-w'])
  if (!found.ok) fail(`The login keychain has no "${PASSWORD_SERVICE}" password for the signing keychain. RELEASING.md says how to add it.`)
  return found.stdout.trim()
}

function run(command, args, problem, options = {}) {
  const result = capture(command, args, options)
  if (!result.ok) fail(`${problem}:\n${result.output}`)
  return result
}

function create() {
  const paths = signingPaths(homedir(), process.env)
  if (existsSync(paths.keychain)) {
    const { sha1 } = releaseSigning()
    say(`Already here: "${SIGNING_NAME}" (${sha1}) in ${paths.keychain}`)
    return
  }
  if (capture('security', ['find-generic-password', '-s', PASSWORD_SERVICE, '-a', PASSWORD_ACCOUNT]).ok) {
    fail(`The login keychain already has a "${PASSWORD_SERVICE}" password but ${paths.keychain} is missing. Restore the folder from its backup rather than making a new certificate: copies already installed only take updates signed with the old one.`)
  }
  mkdirSync(paths.dir, { recursive: true, mode: 0o700 })
  const password = randomBytes(24).toString('hex')
  const work = mkdtempSync(join(tmpdir(), 'tanomu-signing-'))
  try {
    const key = join(work, 'key.pem')
    const cert = join(work, 'cert.pem')
    writeFileSync(join(work, 'cert.cnf'), certificateConfig())
    say(`Making a self-signed code-signing certificate named "${SIGNING_NAME}"`)
    run('openssl', ['req', '-x509', '-newkey', 'rsa:3072', '-sha256', '-days', '36500', '-nodes', '-keyout', key, '-out', cert, '-config', join(work, 'cert.cnf')], 'OpenSSL couldn’t make the certificate')
    // The backup, in a format the macOS keychain can read (OpenSSL 3 needs -legacy for that; LibreSSL has no such flag).
    const pkcs12 = ['pkcs12', '-export', '-inkey', key, '-in', cert, '-name', SIGNING_NAME, '-out', paths.backup, '-passout', 'env:TANOMU_SIGNING_PASSWORD']
    const env = { ...process.env, TANOMU_SIGNING_PASSWORD: password }
    if (!capture('openssl', [...pkcs12, '-legacy'], { env }).ok) run('openssl', pkcs12, 'OpenSSL couldn’t write the backup', { env })
    rmSync(key)
    chmodSync(paths.backup, 0o600)

    say(`Putting it in a keychain of its own: ${paths.keychain}`)
    run('security', ['create-keychain', '-p', password, paths.keychain], 'Couldn’t create the signing keychain')
    run('security', ['set-keychain-settings', paths.keychain], 'Couldn’t set the signing keychain to stay unlocked')
    run('security', ['unlock-keychain', '-p', password, paths.keychain], 'Couldn’t unlock the signing keychain')
    run('security', ['import', paths.backup, '-k', paths.keychain, '-P', password, '-f', 'pkcs12', '-T', '/usr/bin/codesign'], 'Couldn’t import the certificate')
    // Lets codesign use the key without asking.
    run('security', ['set-key-partition-list', '-S', 'apple-tool:,apple:,codesign:', '-s', '-k', password, paths.keychain], 'Couldn’t let codesign use the key')
    run('security', ['add-generic-password', '-s', PASSWORD_SERVICE, '-a', PASSWORD_ACCOUNT, '-w', password, '-T', '/usr/bin/security', '-j', 'Unlocks ~/.tanomu-signing: the keychain and .p12 backup Tanomu releases are signed with.'], 'Couldn’t save the password in the login keychain')
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
  const { sha1 } = releaseSigning()
  say(`Made "${SIGNING_NAME}" (${sha1}).`)
  say(`Back up ${paths.backup} and its password (login keychain: "${PASSWORD_SERVICE}") somewhere safe. Installed copies only take updates signed with it.`)
}

function check() {
  const paths = signingPaths(homedir(), process.env)
  if (!existsSync(paths.keychain)) {
    say(`No release signing certificate on this Mac. Make it once with: npm run signing:create`)
    process.exitCode = 1
    return
  }
  const { sha1 } = releaseSigning()
  say(`"${SIGNING_NAME}" (${sha1}) in ${paths.keychain}; backup ${existsSync(paths.backup) ? paths.backup : 'missing'}`)
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv.includes('--check')) check()
    else create()
  } catch (error) {
    console.error(`✗ ${error.message}`)
    process.exitCode = 1
  }
}

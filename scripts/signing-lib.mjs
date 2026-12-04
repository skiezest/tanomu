// Tanomu's releases are signed with a certificate of its own, made once on the Mac that releases
// (scripts/signing-identity.mjs), not with an Apple Developer ID: it costs nothing and carries no
// company's name. It is stable, so installed copies take updates signed with it (Squirrel checks an
// update against the running app's designated requirement, which names this certificate) and keep
// their Keychain access and permissions across updates. Gatekeeper doesn't know it, so a fresh
// download is opened once with Open Anyway in System Settings › Privacy & Security.
// The decisions as plain functions, so they can be tested (signing-lib.test.ts).
import { join } from 'node:path'

/** The certificate's name: what `codesign -dvv` shows as the app's Authority. */
export const SIGNING_NAME = 'Tanomu'

/** The login keychain item that holds the signing keychain's password (and the backup's). */
export const PASSWORD_SERVICE = 'Tanomu release signing'
export const PASSWORD_ACCOUNT = 'signing keychain'

/** Where the signing keychain and its backup live: ~/.tanomu-signing, or $TANOMU_SIGNING_DIR. */
export function signingPaths(home, env = {}) {
  const dir = env.TANOMU_SIGNING_DIR || join(home, '.tanomu-signing')
  return { dir, keychain: join(dir, 'signing.keychain-db'), backup: join(dir, `${SIGNING_NAME}-signing.p12`) }
}

/** The OpenSSL config for a self-signed certificate that can sign code and nothing else. */
export function certificateConfig(name = SIGNING_NAME) {
  return [
    '[req]',
    'distinguished_name = dn',
    'x509_extensions = ext',
    'prompt = no',
    '[dn]',
    `CN = ${name}`,
    '[ext]',
    'basicConstraints = critical, CA:false',
    'keyUsage = critical, digitalSignature',
    'extendedKeyUsage = critical, codeSigning',
    'subjectKeyIdentifier = hash',
    '',
  ].join('\n')
}

/** The identity named `name` in `security find-identity -p codesigning <keychain>`: its SHA-1, which codesign takes. */
export function findSigningIdentity(output, name = SIGNING_NAME) {
  for (const line of output.split('\n')) {
    const match = line.match(/^\s*\d+\)\s+([0-9A-F]{40})\s+"([^"]+)"/)
    if (match && match[2] === name) return match[1]
  }
  return undefined
}

/** Whether `codesign -d -r-` says the code only accepts what this certificate signed. */
export function pinsCertificate(output, sha1) {
  return new RegExp(`certificate (leaf|root) = H"${sha1}"`, 'i').test(output)
}

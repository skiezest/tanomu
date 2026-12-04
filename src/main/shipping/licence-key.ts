import { createPublicKey, verify } from 'node:crypto'
import type { LicencePayload } from '@shared/release'

/*
 * A licence key is "<base64url payload JSON>.<base64url Ed25519 signature>". The
 * licence server (run alongside the payment provider's webhook) signs it with a
 * private key; the app only holds the public key, so it checks keys offline and
 * never needs to reach a server to start.
 */

export type KeyCheck = { ok: true; licence: LicencePayload } | { ok: false; reason: string }

export function checkLicenceKey(key: string, publicKeyPem: string): KeyCheck {
  const parts = key.trim().replace(/\s+/g, '').split('.')
  if (parts.length !== 2 || !parts[0] || !parts[1]) return { ok: false, reason: 'That doesn’t look like a licence key.' }
  const [body, signature] = parts

  let valid: boolean
  try {
    valid = verify(null, Buffer.from(body, 'base64url'), createPublicKey(publicKeyPem), Buffer.from(signature, 'base64url'))
  } catch {
    valid = false
  }
  if (!valid) return { ok: false, reason: 'This licence key isn’t valid. Check it was copied in full.' }

  let payload: unknown
  try {
    payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'))
  } catch {
    return { ok: false, reason: 'This licence key isn’t valid.' }
  }
  if (!isPayload(payload)) return { ok: false, reason: 'This licence key is for a newer version. Update the app and try again.' }
  return { ok: true, licence: payload }
}

export function isExpired(licence: LicencePayload, at = new Date()): boolean {
  return licence.expiresAt !== undefined && Date.parse(licence.expiresAt) <= at.getTime()
}

function isPayload(value: unknown): value is LicencePayload {
  if (typeof value !== 'object' || value === null) return false
  const v = value as Record<string, unknown>
  return (
    v.v === 1 &&
    typeof v.id === 'string' &&
    (v.plan === 'free' || v.plan === 'pro') &&
    typeof v.issuedAt === 'string' &&
    (v.expiresAt === undefined || typeof v.expiresAt === 'string')
  )
}

import { app } from 'electron'
import type { LicenceStatus } from '@shared/release'
import { JsonFile } from '../json-file'
import { userDataPath } from '../paths'
import { checkLicenceKey, isExpired } from './licence-key'
import { log } from './log'

/**
 * The public half of the licence-signing key, built in from MAIN_VITE_LICENCE_PUBLIC_KEY
 * (a PEM; "\n" escapes allowed so it fits in one env line). Without it every copy runs
 * as free, which today unlocks everything. Development builds can take it from
 * SCOP_LICENCE_PUBLIC_KEY at run time; packaged ones can't, or anyone could swap in
 * their own key and sign themselves a licence.
 */
function publicKey(): string | undefined {
  const raw = import.meta.env.MAIN_VITE_LICENCE_PUBLIC_KEY || (!app.isPackaged ? process.env.SCOP_LICENCE_PUBLIC_KEY : undefined)
  return raw?.replace(/\\n/g, '\n').trim() || undefined
}

export function createLicenceService() {
  const file = new JsonFile<{ key: string }>(userDataPath('licence.json'))

  async function status(): Promise<LicenceStatus> {
    const pem = publicKey()
    if (!pem) return { kind: 'unconfigured' }
    const stored = await file.read().catch(() => null)
    if (!stored?.key) return { kind: 'free' }
    const result = checkLicenceKey(stored.key, pem)
    if (!result.ok) {
      log.warn('[licence] stored key no longer verifies:', result.reason)
      return { kind: 'free' }
    }
    return isExpired(result.licence) ? { kind: 'expired', licence: result.licence } : { kind: 'licensed', licence: result.licence }
  }

  return {
    status,
    handlers: {
      licence: status,
      async activateLicence(key: string): Promise<LicenceStatus> {
        const pem = publicKey()
        if (!pem) throw new Error('This build can’t activate licences yet.')
        const result = checkLicenceKey(key, pem)
        if (!result.ok) throw new Error(result.reason)
        if (isExpired(result.licence)) throw new Error('This licence has expired.')
        await file.write({ key: key.trim().replace(/\s+/g, '') })
        log.info('[licence] activated', result.licence.id, result.licence.plan)
        return status()
      },
      async removeLicence(): Promise<LicenceStatus> {
        await file.write({ key: '' })
        return status()
      },
    },
  }
}

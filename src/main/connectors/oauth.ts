import { app, safeStorage, shell } from 'electron'
import { JsonFile } from '../json-file'
import { userDataPath } from '../paths'
import { createSignIns } from './oauth-flow'

export { SignInCancelled, SignInNeeded } from './oauth-flow'
import type { SignIn } from './sign-in'

/**
 * Connector sign-ins on this Mac: tokens encrypted with the keychain, the service's page in the
 * user's browser, Scop's window brought back once they're done. Runs never see the tokens: the
 * proxy (./proxy) adds a fresh access token to each request.
 */

type Sealed = Record<string, { value: string; encoding: 'safe' | 'plain' }>

const file = new JsonFile<Sealed>(userDataPath('connector-sign-ins.json'))

async function load(id: string): Promise<SignIn | undefined> {
  const entry = ((await file.read().catch(() => null)) ?? {})[id]
  if (!entry) return undefined
  try {
    return JSON.parse(entry.encoding === 'safe' ? safeStorage.decryptString(Buffer.from(entry.value, 'base64')) : entry.value) as SignIn
  } catch {
    return undefined // The keychain entry is gone: the connector asks to sign in again.
  }
}

async function save(id: string, signIn: SignIn): Promise<void> {
  const json = JSON.stringify(signIn)
  const entry = safeStorage.isEncryptionAvailable() ? { value: safeStorage.encryptString(json).toString('base64'), encoding: 'safe' as const } : { value: json, encoding: 'plain' as const }
  await file.write({ ...((await file.read().catch(() => null)) ?? {}), [id]: entry })
}

/** Signed in to this connector on this Mac (whether the service still takes the tokens is another matter). */
export async function hasSignIn(id: string): Promise<boolean> {
  return !!(await load(id))?.tokens?.access_token
}

export async function forgetSignIn(id: string): Promise<void> {
  const stored = (await file.read().catch(() => null)) ?? {}
  if (!(id in stored)) return
  delete stored[id]
  await file.write(stored)
}

export const { signInTo, cancelSignIn, accessToken } = createSignIns({ load, save }, (url) => shell.openExternal(url), () => app.focus({ steal: true }))

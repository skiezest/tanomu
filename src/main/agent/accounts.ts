import { MAIN_ACCOUNT_ID, isAccountId, parseAccountStatus, type AccountStatus } from '@shared/accounts'
import type { ID } from '@shared/types'
import { join } from 'node:path'
import { CommandError, run } from '../exec'
import { userDataPath } from '../paths'
import { envForHome, ownClaudeHome, prepareAccountHome, removeAccountHome } from './account-homes'

/**
 * Running Claude Code on one of your Claude accounts (see shared/accounts.ts). Scop only picks the config folder;
 * signing in is Claude Code's own `claude auth login` on Anthropic's page, and the sign-in stays in the macOS
 * Keychain where Claude Code puts it. Nothing here reads, copies or logs a token.
 */

/** Where the folders of accounts other than Main live. */
const accountsRoot = () => userDataPath('claude-accounts')

/** An account's config folder. */
export function accountHome(id: ID, env: NodeJS.ProcessEnv = process.env): string {
  if (id === MAIN_ACCOUNT_ID) return ownClaudeHome(env)
  if (!isAccountId(id)) throw new Error('That isn’t a Claude account Tanomu knows.')
  return join(accountsRoot(), id)
}

/** The environment that runs Claude Code on an account: Main is Claude Code as you set it up (see envForHome). */
export async function accountEnv(id: ID, base: NodeJS.ProcessEnv): Promise<NodeJS.ProcessEnv> {
  if (id === MAIN_ACCOUNT_ID) return base
  return envForHome(await prepareAccountHome(accountHome(id, base), ownClaudeHome(base)), base)
}

/** Who is signed in to the account, from `claude auth status`. */
export async function accountStatus(command: string, id: ID, base: NodeJS.ProcessEnv): Promise<AccountStatus> {
  let output: string
  try {
    output = await run(command, ['auth', 'status'], { env: await accountEnv(id, base), timeoutMs: 15_000 })
  } catch (error) {
    if (error instanceof CommandError && error.missing) return { id, problem: 'Claude Code isn’t installed yet.' }
    // Signed out, it says so in JSON and exits non-zero.
    output = error instanceof CommandError ? error.stdout : ''
  }
  return parseAccountStatus(id, output)
}

const signingIn = new Map<ID, Promise<AccountStatus>>()

/**
 * Signs the account in on Anthropic's own page (`claude auth login --claudeai` opens the browser and exits once
 * you're done). Resolves with who is signed in now.
 */
export function signInAccount(command: string, id: ID, base: NodeJS.ProcessEnv): Promise<AccountStatus> {
  const pending =
    signingIn.get(id) ??
    (async () => {
      try {
        await run(command, ['auth', 'login', '--claudeai'], { env: await accountEnv(id, base), timeoutMs: 10 * 60_000 })
      } catch (error) {
        const status = await accountStatus(command, id, base)
        return status.signedIn ? status : { ...status, problem: `Sign-in didn’t finish: ${(error as Error).message}` }
      }
      return accountStatus(command, id, base)
    })().finally(() => signingIn.delete(id))
  signingIn.set(id, pending)
  return pending
}

/**
 * Removes an account other than Main: Claude Code signs it out, which deletes its Keychain item, then its folder
 * goes. Conversations stay, since they live in Main's folder.
 */
export async function removeAccount(command: string, id: ID, base: NodeJS.ProcessEnv): Promise<void> {
  if (id === MAIN_ACCOUNT_ID) throw new Error('Main is Claude Code’s own sign-in. Rename it instead, or sign out in Terminal.')
  const home = accountHome(id, base)
  try {
    await run(command, ['auth', 'logout'], { env: await accountEnv(id, base), timeoutMs: 30_000 })
  } catch (error) {
    // Without Claude Code the sign-in would stay in the Keychain with nothing left to remove it: keep the account.
    if (error instanceof CommandError && error.missing) throw new Error('Claude Code is needed to sign this account out. Install it, then remove the account.')
    // Already signed out: nothing to remove from the Keychain.
  }
  await removeAccountHome(home, accountsRoot())
}

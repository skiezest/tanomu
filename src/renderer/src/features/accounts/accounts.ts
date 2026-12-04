import { create } from 'zustand'
import { MAIN_ACCOUNT_ID, accountsOf, activeAccount, nextAccount, type AccountStatus, type ClaudeAccount } from '@shared/accounts'
import type { ID } from '@shared/types'
import { bridge } from '@/bridge'
import { toast } from '@/ds'
import { newId } from '@/state/ids'
import { useScop } from '@/state/store'

/**
 * Claude accounts in the UI (see shared/accounts.ts): who each is signed in as, and the actions on them. Signing in
 * happens on Anthropic's page; Scop only learns the email and plan from `claude auth status`.
 */

type Busy = 'signIn' | 'remove'

interface AccountUi {
  statuses: Record<ID, AccountStatus | undefined>
  busy: Record<ID, Busy | undefined>
  /** The account whose name is being edited in Settings (a new one starts there). */
  editing?: ID
}

export const useAccountUi = create<AccountUi>(() => ({ statuses: {}, busy: {} }))

const state = () => useScop.getState()
const setStatus = (status: AccountStatus) => useAccountUi.setState((s) => ({ statuses: { ...s.statuses, [status.id]: status } }))
const setBusy = (id: ID, busy: Busy | undefined) => useAccountUi.setState((s) => ({ busy: { ...s.busy, [id]: busy } }))

/** Asks Claude Code who each account is signed in as. */
export function refreshAccounts(): Promise<void> {
  return Promise.all(accountsOf(state().settings).map((account) => refreshAccount(account.id))).then(() => undefined)
}

/** After Claude Code signs in another way (the guide, Settings › Agents): updates the accounts already shown. */
export function refreshShownAccounts(): void {
  if (Object.keys(useAccountUi.getState().statuses).length) void refreshAccounts()
}

export async function refreshAccount(id: ID): Promise<void> {
  try {
    setStatus(await bridge.agent.accountStatus(id))
  } catch (error) {
    setStatus({ id, problem: (error as Error).message })
  }
}

/** Opens Anthropic's sign-in page for the account; resolves once it's done (or abandoned). */
export async function signInAccount(id: ID): Promise<void> {
  setBusy(id, 'signIn')
  try {
    const status = await bridge.agent.signInAccount(id)
    setStatus(status)
    if (status.problem) toast({ title: 'Sign-in didn’t finish', body: status.problem })
  } catch (error) {
    toast({ title: 'Couldn’t sign in', body: (error as Error).message })
  } finally {
    setBusy(id, undefined)
  }
}

/** Adds an account with a name to edit, and starts its sign-in. */
export function addAccount(): ClaudeAccount {
  const settings = state().settings
  const taken = new Set(accountsOf(settings).map((account) => account.name))
  const name = ['Work', 'Personal', 'Client'].find((candidate) => !taken.has(candidate)) ?? `Account ${accountsOf(settings).length + 1}`
  const account: ClaudeAccount = { id: newId(), name }
  state().updateSettings({ accounts: [...(settings.accounts ?? []), account] })
  useAccountUi.setState({ editing: account.id })
  state().navigate({ kind: 'settings', section: 'accounts' })
  void signInAccount(account.id)
  return account
}

/** Renames an account; Main's name is kept in the list too. */
export function renameAccount(id: ID, name: string): void {
  const settings = state().settings
  const saved = settings.accounts ?? []
  const accounts = saved.some((account) => account.id === id) ? saved.map((account) => (account.id === id ? { ...account, name } : account)) : [...saved, { id, name }]
  state().updateSettings({ accounts })
}

/** Makes the account the one new work runs on, and the Delegate from its next turn. */
export function makeActive(id: ID, announce = false): void {
  state().updateSettings({ activeAccountId: id === MAIN_ACCOUNT_ID ? undefined : id })
  if (announce) {
    const account = activeAccount(state().settings)
    toast({ title: `New work runs on ${account.name}`, body: 'So does the Delegate. Tasks that already ran stay on their account: pick another in a task’s sidebar.' })
  }
}

/** The "switch account" shortcut: the next account becomes active. */
export function switchToNextAccount(): void {
  makeActive(nextAccount(state().settings).id, true)
}

/** Signs the account out (Claude Code deletes its Keychain item), deletes its folder and forgets it everywhere. */
export async function removeAccount(id: ID): Promise<void> {
  if (id === MAIN_ACCOUNT_ID) return
  setBusy(id, 'remove')
  try {
    await bridge.agent.removeAccount(id)
    state().forgetAccount(id)
    useAccountUi.setState((s) => ({ statuses: { ...s.statuses, [id]: undefined } }))
  } catch (error) {
    toast({ title: 'Couldn’t remove the account', body: (error as Error).message })
  } finally {
    setBusy(id, undefined)
  }
}

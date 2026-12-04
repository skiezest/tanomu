import type { ID, Project, Settings, Task } from './types'
import { isLocalModel } from './local-models'
import { runProvider } from './sessions'

/**
 * Claude accounts Scop can run Claude Code on, chosen by you: the one new work uses, one per project, or one for a
 * single task. Scop never switches account by itself, and in particular never when an account reaches its usage
 * limit. Anthropic's Usage Policy forbids using several accounts to "circumvent product guardrails" and bypassing
 * "restrictions … established within our products", which is what rotating accounts past a limit would be. Accounts
 * are for work that belongs to different accounts: personal and work, or a client's organisation.
 *
 * Credentials never pass through Scop. Each extra account is its own Claude Code config folder (CLAUDE_CONFIG_DIR),
 * signed in on Anthropic's own page with `claude auth login`; Claude Code keeps the sign-in in the macOS Keychain, in
 * an item of that folder's own. Anthropic's terms say apps may not "collect, store, or intermediate Claude.ai
 * credentials or session tokens", so Scop only chooses the folder. See src/main/agent/accounts.ts.
 */
export interface ClaudeAccount {
  id: ID
  /** What you call it: "Personal", "Work". */
  name: string
}

/** The account a run used, kept on the task's agent. */
export type AccountRef = Pick<ClaudeAccount, 'id' | 'name'>

/** Claude Code's own sign-in (~/.claude), the one Scop always used. Always there; it can be renamed, not removed. */
export const MAIN_ACCOUNT_ID = 'main'
export const MAIN_ACCOUNT: ClaudeAccount = { id: MAIN_ACCOUNT_ID, name: 'Main' }

/** Ids name folders on disk, so they are kept to plain characters. */
export const isAccountId = (id: unknown): id is ID => typeof id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(id)

/** Every account, Main first. Saved entries that aren't accounts are dropped. */
export function accountsOf(settings: Pick<Settings, 'accounts'>): ClaudeAccount[] {
  const saved = (settings.accounts ?? []).filter((account) => account && isAccountId(account.id) && typeof account.name === 'string')
  const main = saved.find((account) => account.id === MAIN_ACCOUNT_ID)
  return [{ ...MAIN_ACCOUNT, ...main, name: main?.name.trim() || MAIN_ACCOUNT.name }, ...saved.filter((account) => account.id !== MAIN_ACCOUNT_ID)]
}

/** The account new work runs on when its project doesn't name one. */
export function activeAccount(settings: Pick<Settings, 'accounts' | 'activeAccountId'>): ClaudeAccount {
  const accounts = accountsOf(settings)
  return accounts.find((account) => account.id === settings.activeAccountId) ?? accounts[0]
}

/** Why a task runs on its account, for the task's sidebar. */
export type AccountSource = 'task' | 'started' | 'project' | 'active'

export interface ResolvedAccount {
  account: ClaudeAccount
  source: AccountSource
}

/**
 * The account a task's next run uses:
 * 1. the one picked for the task itself;
 * 2. the one it last ran on, so a conversation stays where it started when you change the active account;
 * 3. its project's account;
 * 4. the active account.
 * An account that has since been removed is skipped.
 */
export function resolveAccount(
  task: Pick<Task, 'accountId'> & { agent: { account?: AccountRef } },
  project: Pick<Project, 'accountId'> | undefined,
  settings: Pick<Settings, 'accounts' | 'activeAccountId'>,
): ResolvedAccount {
  const accounts = accountsOf(settings)
  const find = (id: ID | undefined) => (id ? accounts.find((account) => account.id === id) : undefined)
  const own = find(task.accountId)
  if (own) return { account: own, source: 'task' }
  const started = find(task.agent.account?.id)
  if (started) return { account: started, source: 'started' }
  const projects = find(project?.accountId)
  if (projects) return { account: projects, source: 'project' }
  return { account: activeAccount(settings), source: 'active' }
}

/** Whether there is more than one account, so it is worth showing which one a task runs on. */
export const hasSeveralAccounts = (settings: Pick<Settings, 'accounts'>) => accountsOf(settings).length > 1

/**
 * Whether the task's next run signs in to a Claude account at all: Codex has its own sign-in, and a local model
 * (the task's, or Settings' default) needs none.
 */
export function runsOnAccount(task: Pick<Task, 'agent' | 'origin' | 'model'>, settings: Pick<Settings, 'provider' | 'model'>): boolean {
  return runProvider(task, settings.provider ?? 'claude', true) === 'claude' && !isLocalModel(task.model ?? settings.model)
}

/**
 * The account a board card names: only one that isn't what new work in its project runs on, so a card says so when
 * it is the exception (it started on another account, or was moved to one) and the board stays quiet otherwise.
 */
export function cardAccount(
  task: Pick<Task, 'accountId'> & { agent: { account?: AccountRef } },
  project: Pick<Project, 'accountId'> | undefined,
  settings: Pick<Settings, 'accounts' | 'activeAccountId'>,
): ClaudeAccount | undefined {
  if (!hasSeveralAccounts(settings)) return undefined
  const { account } = resolveAccount(task, project, settings)
  return account.id === resolveAccount({ agent: {} }, project, settings).account.id ? undefined : account
}

/** The account after the active one, for the "switch account" shortcut. */
export function nextAccount(settings: Pick<Settings, 'accounts' | 'activeAccountId'>): ClaudeAccount {
  const accounts = accountsOf(settings)
  const index = accounts.findIndex((account) => account.id === activeAccount(settings).id)
  return accounts[(index + 1) % accounts.length]
}

/** What Scop learns about an account from `claude auth status`: never a token, only who is signed in. */
export interface AccountStatus {
  id: ID
  /** Undefined when Claude Code couldn't say (an old version, or it isn't installed). */
  signedIn?: boolean
  email?: string
  /** The organisation the sign-in belongs to. */
  org?: string
  /** "max", "pro", "team"… */
  plan?: string
  /** Why it couldn't be checked or signed in. */
  problem?: string
}

/** Who is signed in, from `claude auth status`'s JSON. */
export function parseAccountStatus(id: ID, output: string): AccountStatus {
  try {
    const info = JSON.parse(output.slice(output.indexOf('{'), output.lastIndexOf('}') + 1)) as Record<string, unknown>
    const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : undefined)
    const signedIn = typeof info.loggedIn === 'boolean' ? info.loggedIn : undefined
    if (!signedIn) return { id, signedIn }
    return { id, signedIn, email: text(info.email), org: text(info.orgName), plan: text(info.subscriptionType) }
  } catch {
    return { id }
  }
}

/** "name@work.com · Max", or what is missing. */
export function describeStatus(status: AccountStatus | undefined): string {
  if (!status) return 'Checking…'
  if (status.problem) return status.problem
  if (status.signedIn === false) return 'Not signed in'
  if (status.signedIn === undefined) return 'Sign-in unknown'
  const plan = status.plan ? status.plan[0].toUpperCase() + status.plan.slice(1) : undefined
  return [status.email, plan].filter(Boolean).join(' · ') || 'Signed in'
}

/** Drops a removed account from everything that named it: the active account, projects and tasks. */
export function forgetAccount<P extends Pick<Project, 'accountId'>, T extends Pick<Task, 'accountId'>>(
  id: ID,
  settings: Pick<Settings, 'accounts' | 'activeAccountId'>,
  projects: P[],
  tasks: T[],
): { settings: Pick<Settings, 'accounts' | 'activeAccountId'>; projects: P[]; tasks: T[] } {
  if (id === MAIN_ACCOUNT_ID) return { settings, projects, tasks }
  const drop = <X extends { accountId?: ID }>(item: X): X => {
    if (item.accountId !== id) return item
    const { accountId: _gone, ...rest } = item
    return rest as X
  }
  return {
    settings: {
      accounts: (settings.accounts ?? []).filter((account) => account.id !== id),
      activeAccountId: settings.activeAccountId === id ? undefined : settings.activeAccountId,
    },
    projects: projects.map(drop),
    tasks: tasks.map(drop),
  }
}

/** Every account's id and the active one's: whose plan limits Scop keeps (main/limits). */
export function limitAccounts(settings: Pick<Settings, 'accounts' | 'activeAccountId'>): { ids: ID[]; active: ID } {
  return { ids: accountsOf(settings).map((account) => account.id), active: activeAccount(settings).id }
}

/**
 * A listener for settings saves that calls `then` only when the accounts or the active one changed since the last call
 * (or since it was made): what shows another account's plan limits when new work moves to it, and reads a new one's.
 */
export function whenAccountsChange(settings: () => Pick<Settings, 'accounts' | 'activeAccountId'>, then: () => void): () => void {
  const key = () => JSON.stringify(limitAccounts(settings()))
  let last = key()
  return () => {
    const next = key()
    if (next === last) return
    last = next
    then()
  }
}

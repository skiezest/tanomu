import { MAIN_ACCOUNT_ID } from '@shared/accounts'
import { mergeWindows, readClaudeEvent, type LimitProvider, type LimitWindow, type ProviderLimits, type UsageLimits } from '@shared/limits'

/**
 * Plan limits for Claude and Codex, kept current for the machine button and its dropdown (see shared/limits.ts).
 *
 * Claude: every run's stream carries a `rate_limit_event`, so while agents run the numbers come for free. When
 * none has come for a while, `claude -p /usage` reads them without calling a model. Codex: `codex app-server`'s
 * `account/rateLimits/read`, more often while a Codex run is going (its `exec --json` stream doesn't carry them).
 * The readers are in readers.ts; this file decides when to read and keeps the latest, Claude's per account.
 */

/** What a reader found. */
export type Reading = { state: 'ok'; windows: LimitWindow[]; limited?: boolean } | { state: 'absent' } | { state: 'unreadable'; reason: string }

/** Without fresh numbers from a run, read again after this long. */
export const IDLE_EVERY_MS = 10 * 60_000
/** While a Codex run is going, read Codex this often. */
export const CODEX_RUNNING_EVERY_MS = 2 * 60_000
/** How often the timer looks at what's due. */
const TICK_MS = 30_000
/** Nothing is read again sooner than this, whoever asks (the popover opening, a tick). */
export const FRESH_MS = 60_000

/** Which Claude accounts there are, and the one new work runs on (shared/accounts.ts). */
export interface LimitAccounts {
  ids: string[]
  active: string
}

const ONE_ACCOUNT: LimitAccounts = { ids: [MAIN_ACCOUNT_ID], active: MAIN_ACCOUNT_ID }

/** What is read on its own: Codex, or Claude on one account. */
type Key = 'codex' | `claude:${string}`

const claudeKey = (account: string): Key => `claude:${account}`

/**
 * `readers.claude` reads one account's numbers. Every account is kept apart, so picking another account for new work
 * shows its numbers at once; the snapshot's Claude entry is the active account's, and `accounts` has each one's when
 * there are several.
 */
export function createLimitsService(
  readers: { claude: (account: string) => Promise<Reading>; codex: () => Promise<Reading> },
  broadcast: (limits: UsageLimits) => void,
  clock: () => number = Date.now,
  accounts: () => LimitAccounts = () => ONE_ACCOUNT,
) {
  const state = new Map<Key, ProviderLimits>()
  const reading = new Map<Key, Promise<void>>()
  /** Runs going now, per provider: Codex is read more often while one is. */
  const running: Record<LimitProvider, number> = { claude: 0, codex: 0 }
  /** When each was last asked, whatever the answer: a failing one isn't retried every tick. */
  const askedAt = new Map<Key, number>()
  let timer: ReturnType<typeof setInterval> | undefined
  let last = ''

  const keys = (): Key[] => [...accounts().ids.map(claudeKey), 'codex']

  function snapshot(): UsageLimits {
    const { ids, active } = accounts()
    const claude = state.get(claudeKey(active))
    const codex = state.get('codex')
    const providers = [claude, codex].filter((p): p is ProviderLimits => !!p)
    if (ids.length < 2) return { providers }
    const each = ids.flatMap((id) => {
      const limits = state.get(claudeKey(id))
      return limits ? [[id, limits] as const] : []
    })
    return { providers, accounts: Object.fromEntries(each) }
  }

  /** Tells the window, only when what it shows changed. */
  function send() {
    const next = snapshot()
    const text = JSON.stringify(next)
    if (text === last) return
    last = text
    broadcast(next)
  }

  function set(key: Key, next: ProviderLimits) {
    state.set(key, next)
    send()
  }

  function read(key: Key): Promise<void> {
    const current = reading.get(key)
    if (current) return current
    const at = clock()
    askedAt.set(key, at)
    const provider: LimitProvider = key === 'codex' ? 'codex' : 'claude'
    const ask = key === 'codex' ? readers.codex() : readers.claude(key.slice('claude:'.length))
    const next = ask
      .catch((error: unknown): Reading => ({ state: 'unreadable', reason: (error as Error).message }))
      .then((result) => {
        if (result.state !== 'ok') return set(key, { provider, state: result.state, windows: [], ...(result.state === 'unreadable' ? { reason: result.reason } : {}) })
        const previous = state.get(key)
        // A live event that came in while this read ran is newer than it.
        if (previous?.state === 'ok' && (previous.readAt ?? 0) > at) return set(key, { ...previous, windows: mergeWindows(result.windows, previous.windows) })
        set(key, { provider, state: 'ok', windows: result.windows, readAt: at, ...(result.limited ? { limited: true } : {}) })
      })
      .finally(() => reading.delete(key))
    reading.set(key, next)
    return next
  }

  /** Whether the numbers are old enough to read again. */
  function due(key: Key, now: number, freshFor: number): boolean {
    const current = state.get(key)
    const last = Math.max(askedAt.get(key) ?? 0, current?.readAt ?? 0)
    if (now - last < Math.min(freshFor, FRESH_MS)) return false
    // A window that reset since the last reading has started over: read the new one.
    if (current?.windows.some((w) => w.resetsAt !== undefined && w.resetsAt <= now && w.resetsAt > last)) return true
    return now - last >= freshFor
  }

  const every = (key: Key) => (key === 'codex' && running.codex ? CODEX_RUNNING_EVERY_MS : IDLE_EVERY_MS)

  function tick(): Promise<void> {
    const now = clock()
    return Promise.all(keys().filter((key) => due(key, now, every(key))).map(read)).then(() => undefined)
  }

  return {
    handlers: {
      read: async (): Promise<UsageLimits> => snapshot(),
      /** Reads again what's over a minute old; everything with `force`. */
      async refresh(force?: boolean): Promise<UsageLimits> {
        const now = clock()
        await Promise.all(keys().filter((key) => force || due(key, now, FRESH_MS)).map(read))
        return snapshot()
      },
    },
    /** Reads once now, then whenever the numbers get old. */
    start() {
      if (timer) return
      for (const key of keys()) void read(key)
      timer = setInterval(() => void tick(), TICK_MS)
      timer.unref?.()
    },
    shutdown() {
      clearInterval(timer)
      timer = undefined
    },
    /** What the timer does, for tests. */
    tick,
    /**
     * The accounts or the active one changed: the window gets the active account's numbers at once, and an account
     * never read (just added) is read now.
     */
    accountsChanged() {
      send()
      for (const id of accounts().ids) if (!state.has(claudeKey(id)) && !reading.has(claudeKey(id))) void read(claudeKey(id))
    },
    /**
     * Every line of a Claude Code run (task or Delegate) on `account` (the active one when not said): its
     * rate_limit_event keeps that account's numbers live.
     */
    observeClaudeLine(line: string, account?: string) {
      const event = readClaudeEvent(line)
      if (!event) return
      const key = claudeKey(account ?? accounts().active)
      const previous = state.get(key)
      const windows = previous?.state === 'ok' ? mergeWindows(previous.windows, event.windows) : event.windows
      if (!windows.length) return
      set(key, { provider: 'claude', state: 'ok', windows, readAt: clock(), ...(event.limited ? { limited: true } : {}) })
    },
    /** A run started or ended. A Codex run that ended has used some of the limit: read it. */
    runChanged(provider: LimitProvider, started: boolean) {
      running[provider] = Math.max(0, running[provider] + (started ? 1 : -1))
      if (provider === 'codex' && !started) void read('codex')
    },
  }
}

export type LimitsService = ReturnType<typeof createLimitsService>

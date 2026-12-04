import type { ScopBridge } from '@shared/bridge'
import type { LimitWindow, ProviderLimits, UsageLimits } from '@shared/limits'
import { windowLabel } from '@shared/limits'
import { MAIN_ACCOUNT_ID, limitAccounts } from '@shared/accounts'
import type { Settings } from '@shared/types'

const HOUR = 3_600_000

/**
 * Plan limits for the browser build and the demo: Claude part-way through its windows, Codex running low, and both
 * creeping up as the simulated agents work. Each Claude account has its own numbers (the demo has three accounts):
 * Work has plenty left, Client is low on its week, and an account added here starts fresh. Only the account new work
 * runs on moves as agents work. `?limits=` picks another starting point for screenshots: `critical`, `limited` (Main
 * has hit its 5-hour limit), `unreadable` (Codex can't be read), `claude` (only Claude set up) or `fresh`.
 */
export function createWebLimits(settings: () => Pick<Settings, 'accounts' | 'activeAccountId'> | undefined): ScopBridge['limits'] & {
  spend(provider: 'claude' | 'codex', percent: number): void
  /** The accounts or the active one changed (a save): the window gets the active account's numbers. */
  accountsChanged(): void
} {
  const scenario = new URLSearchParams(window.location.search).get('limits')
  const now = Date.now()
  const window_ = (id: string, usedPercent: number, inHours: number): LimitWindow => ({ id, label: windowLabel(id), usedPercent, resetsAt: now + inHours * HOUR })
  const claude = (windows: LimitWindow[], limited = false): ProviderLimits => ({ provider: 'claude', state: 'ok', readAt: now, windows, ...(limited ? { limited } : {}) })
  const main = claude(
    scenario === 'critical'
      ? [window_('five_hour', 97, 0.7), window_('seven_day', 81, 62), window_('seven_day_fable', 12, 62)]
      : scenario === 'limited'
        ? [window_('five_hour', 100, 1.4), window_('seven_day', 72, 62), window_('seven_day_fable', 12, 62)]
        : scenario === 'fresh'
          ? [window_('five_hour', 4, 4.8), window_('seven_day', 9, 150), window_('seven_day_fable', 0, 150)]
          : [window_('five_hour', 62, 2.6), window_('seven_day', 44, 62), window_('seven_day_fable', 3, 62)],
    scenario === 'limited',
  )
  const accounts: Record<string, ProviderLimits> = {
    [MAIN_ACCOUNT_ID]: main,
    work: claude([window_('five_hour', 18, 3.9), window_('seven_day', 31, 110), window_('seven_day_fable', 6, 110)]),
    client: claude([window_('five_hour', 35, 1.8), window_('seven_day', 86, 20), window_('seven_day_fable', 0, 20)]),
  }
  let codex: ProviderLimits =
    scenario === 'unreadable'
      ? { provider: 'codex', state: 'unreadable', windows: [], reason: "Couldn't read Codex's usage just now." }
      : scenario === 'claude'
        ? { provider: 'codex', state: 'absent', windows: [] }
        : { provider: 'codex', state: 'ok', readAt: now, windows: scenario === 'fresh' ? [window_('five_hour', 0, 5), window_('seven_day', 2, 160)] : [window_('five_hour', 84, 1.2), window_('seven_day', 30, 96)] }
  const listeners = new Set<(limits: UsageLimits) => void>()

  /** As main sends it: Claude's entry is the active account's, and with several, each account's. */
  const snapshot = (): UsageLimits => {
    const { ids, active } = limitAccounts(settings() ?? {})
    // An account added in the browser starts with plenty left.
    for (const id of ids) accounts[id] ??= claude([window_('five_hour', 0, 5), window_('seven_day', 3, 160)])
    const providers = [accounts[active], codex]
    return ids.length < 2 ? { providers } : { providers, accounts: Object.fromEntries(ids.map((id) => [id, accounts[id]])) }
  }
  const send = () => {
    const limits = snapshot()
    listeners.forEach((listener) => listener(limits))
  }
  const fill = (p: ProviderLimits, percent: number): ProviderLimits =>
    p.state === 'ok'
      ? { ...p, readAt: Date.now(), windows: p.windows.map((w) => (w.id.startsWith('seven_day_') ? w : { ...w, usedPercent: Math.min(100, Math.round((w.usedPercent + (w.id === 'five_hour' ? percent : percent / 4)) * 10) / 10) })) }
      : p
  const fresh = (p: ProviderLimits): ProviderLimits => (p.state === 'ok' ? { ...p, readAt: Date.now() } : p)

  return {
    read: async () => snapshot(),
    refresh: async () => {
      for (const id of Object.keys(accounts)) accounts[id] = fresh(accounts[id])
      codex = fresh(codex)
      send()
      return snapshot()
    },
    onChange(listener) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    /** A simulated agent did some work: its provider's windows fill a little (Claude's on the active account). */
    spend(provider, percent) {
      if (provider === 'codex') codex = fill(codex, percent)
      else {
        const { active } = limitAccounts(settings() ?? {})
        accounts[active] = fill(accounts[active] ?? main, percent)
      }
      send()
    },
    accountsChanged: send,
  }
}

/**
 * How much is left of the user's plan limits on Claude and Codex, and when each window resets.
 *
 * Scop never reads either account's token. The CLIs report the numbers themselves:
 * - Claude Code streams a `rate_limit_event` in every run (`rate_limit_info.unifiedWindows`), and answers
 *   `claude -p /usage` without calling a model.
 * - Codex answers `account/rateLimits/read` in `codex app-server` (primary and secondary windows).
 *
 * Both plans have a short window (5 hours) and a weekly one; Claude also has weekly windows per model.
 */

export type LimitProvider = 'claude' | 'codex'

export const LIMIT_PROVIDERS: LimitProvider[] = ['claude', 'codex']

export const PROVIDER_NAMES: Record<LimitProvider, string> = { claude: 'Claude', codex: 'Codex' }

export interface LimitWindow {
  /** Stable across sources, so a live event updates what `/usage` read: `five_hour`, `seven_day`, `seven_day_fable`… */
  id: string
  /** "5 hours", "Week", "Week · Fable". */
  label: string
  /** 0–100. */
  usedPercent: number
  /** When the window starts over, in ms. */
  resetsAt?: number
}

export interface ProviderLimits {
  provider: LimitProvider
  /**
   * `ok`: the windows below are current. `unreadable`: signed in, but the numbers couldn't be read (`reason` says why,
   * and nothing is shown in their place). `absent`: not installed or not signed in, so there's no limit to show.
   */
  state: 'ok' | 'unreadable' | 'absent'
  windows: LimitWindow[]
  reason?: string
  /** When the numbers were read, in ms. */
  readAt?: number
  /** The provider says a limit is hit right now: agents on it stop until it resets. */
  limited?: boolean
}

export interface UsageLimits {
  /** Claude's entry is the active account's: the one new work runs on (shared/accounts.ts). */
  providers: ProviderLimits[]
  /** With several Claude accounts, each one's limits by account id, the active one's included. */
  accounts?: Record<string, ProviderLimits>
}

export const EMPTY_LIMITS: UsageLimits = { providers: [] }

/** At or under this much left, a window reads as running low (amber, and a notice). */
export const LOW_LEFT = 20
/** At or under this much left, it's about to stop agents (red, and a second notice). */
export const CRITICAL_LEFT = 5

export type LimitLevel = 'ok' | 'low' | 'critical'

/** What's left of a window, 0–100. A window whose reset time has passed has started over. */
export function leftPercent(window: LimitWindow, now: number): number {
  if (window.resetsAt !== undefined && window.resetsAt <= now) return 100
  return Math.max(0, Math.min(100, Math.round(100 - window.usedPercent)))
}

export function levelOf(left: number): LimitLevel {
  return left <= CRITICAL_LEFT ? 'critical' : left <= LOW_LEFT ? 'low' : 'ok'
}

/** The window with the least left: the one that stops agents first. */
export function tightest(limits: ProviderLimits, now: number): LimitWindow | undefined {
  let best: LimitWindow | undefined
  for (const window of limits.windows) if (!best || leftPercent(window, now) < leftPercent(best, now)) best = window
  return best
}

/** The providers worth showing: set up, in a fixed order. */
export function shownProviders(limits: UsageLimits): ProviderLimits[] {
  return LIMIT_PROVIDERS.map((p) => limits.providers.find((l) => l.provider === p)).filter((l): l is ProviderLimits => !!l && l.state !== 'absent')
}

/** A provider's level: a hit limit is critical whatever the numbers say. */
export function providerLevel(limits: ProviderLimits, now: number): LimitLevel {
  if (limits.limited) return 'critical'
  const window = tightest(limits, now)
  return window ? levelOf(leftPercent(window, now)) : 'ok'
}

/**
 * The provider with the least left, low or not: what the machine button's ring shows, always, once a provider can be
 * read. A hit limit counts as nothing left. Undefined while no provider has numbers to read.
 */
export function tightestProvider(providers: ProviderLimits[], now: number): { provider: LimitProvider; level: LimitLevel; left: number } | undefined {
  let worst: { provider: LimitProvider; level: LimitLevel; left: number } | undefined
  for (const p of providers) {
    if (p.state !== 'ok') continue
    const window = tightest(p, now)
    if (!window && !p.limited) continue
    const left = p.limited ? 0 : leftPercent(window!, now)
    if (!worst || left < worst.left) worst = { provider: p.provider, level: providerLevel(p, now), left }
  }
  return worst
}

/**
 * The provider running lowest, when one runs low: what tints the machine button's ring and raises the notices. The
 * full usage lives in its dropdown. Undefined while every provider has room (or can't be read), so it stays quiet.
 */
export function lowestProvider(providers: ProviderLimits[], now: number): { provider: LimitProvider; level: Exclude<LimitLevel, 'ok'>; left: number } | undefined {
  const worst = tightestProvider(providers, now)
  return worst && worst.level !== 'ok' ? { ...worst, level: worst.level } : undefined
}

// —— Windows by id ——

const MODEL_WEEK = /^seven_day_(opus|sonnet|haiku|fable)$/

/** Windows in the order the popover lists them: the short window, the week, then weeks per model. */
const rank = (id: string) => (id === 'five_hour' ? 0 : id === 'seven_day' ? 1 : 2)

export function windowLabel(id: string): string {
  if (id === 'five_hour') return '5 hours'
  if (id === 'seven_day') return 'Week'
  const model = MODEL_WEEK.exec(id)?.[1]
  if (model) return `Week · ${capitalise(model)}`
  const minutes = /^window_(\d+)$/.exec(id)?.[1]
  return minutes ? durationLabel(Number(minutes)) : id
}

const capitalise = (word: string) => word.charAt(0).toUpperCase() + word.slice(1)

function durationLabel(minutes: number): string {
  if (minutes % (60 * 24 * 7) === 0) return minutes === 60 * 24 * 7 ? 'Week' : `${minutes / (60 * 24 * 7)} weeks`
  if (minutes % (60 * 24) === 0) return minutes === 60 * 24 ? 'Day' : `${minutes / (60 * 24)} days`
  if (minutes % 60 === 0) return minutes === 60 ? '1 hour' : `${minutes / 60} hours`
  return `${minutes} minutes`
}

const makeWindow = (id: string, usedPercent: number, resetsAt?: number): LimitWindow => ({
  id,
  label: windowLabel(id),
  usedPercent: Math.round(Math.max(0, Math.min(100, usedPercent)) * 10) / 10,
  ...(resetsAt !== undefined ? { resetsAt } : {}),
})

const sortWindows = (windows: LimitWindow[]) => [...windows].sort((a, b) => rank(a.id) - rank(b.id) || a.id.localeCompare(b.id))

/** Newer readings replace the windows they name; windows they don't mention (a model's week) are kept. */
export function mergeWindows(previous: LimitWindow[], incoming: LimitWindow[]): LimitWindow[] {
  const byId = new Map(previous.map((w) => [w.id, w]))
  for (const window of incoming) byId.set(window.id, window)
  return sortWindows([...byId.values()])
}

/** Epoch seconds or milliseconds, to milliseconds. */
const toMs = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? (value < 1e12 ? value * 1000 : value) : undefined

// —— Claude Code ——

export interface ClaudeReading {
  windows: LimitWindow[]
  limited: boolean
}

/**
 * A `rate_limit_event` line from Claude Code's stream-json output, or undefined for any other line. Shape (2.1.330):
 * `{ type, rate_limit_info: { status, resetsAt, rateLimitType, unifiedWindows: { five_hour: { utilization: 0.38,
 * resetsAt, status }, seven_day: {…} } } }`, utilization a fraction, resetsAt in epoch seconds.
 */
export function readClaudeEvent(line: string): ClaudeReading | undefined {
  // Cheap test first: every line of every run passes through here.
  if (!line.includes('"rate_limit_event"')) return undefined
  let message: { type?: string; rate_limit_info?: Record<string, unknown> }
  try {
    message = JSON.parse(line)
  } catch {
    return undefined
  }
  const info = message?.type === 'rate_limit_event' ? message.rate_limit_info : undefined
  if (!info) return undefined
  const unified = (info.unifiedWindows ?? {}) as Record<string, { utilization?: unknown; resetsAt?: unknown; status?: unknown }>
  const windows: LimitWindow[] = []
  let limited = info.status === 'rejected'
  for (const [id, window] of Object.entries(unified)) {
    if (id !== 'five_hour' && id !== 'seven_day' && !MODEL_WEEK.test(id)) continue
    const rejected = window?.status === 'rejected'
    limited ||= rejected
    const used = typeof window?.utilization === 'number' ? window.utilization * 100 : rejected ? 100 : undefined
    if (used === undefined) continue
    windows.push(makeWindow(id, used, toMs(window.resetsAt)))
  }
  // An older Claude Code without unifiedWindows says only which window is hit, and when it resets.
  if (!windows.length && limited && typeof info.rateLimitType === 'string' && (info.rateLimitType === 'five_hour' || info.rateLimitType === 'seven_day')) {
    windows.push(makeWindow(info.rateLimitType, 100, toMs(info.resetsAt)))
  }
  return windows.length || limited ? { windows: sortWindows(windows), limited } : undefined
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

/**
 * Reads `claude -p /usage`'s text:
 *
 *     Current session: 39% used · resets Nov 22 at 12am (Europe/Paris)
 *     Current week (all models): 57% used · resets Nov 24 at 5pm (Europe/Paris)
 *     Current week (Fable): 0% used · resets Nov 24 at 5pm (Europe/Paris)
 *
 * Times are in this Mac's time zone, which is the one Claude Code prints them in.
 */
export function parseClaudeUsage(text: string, now: number): LimitWindow[] {
  const windows: LimitWindow[] = []
  for (const line of text.split('\n')) {
    const match = /^\s*Current (session|week)(?:\s*\(([^)]+)\))?\s*:\s*(\d+(?:\.\d+)?)%\s*used(?:\s*·\s*resets\s+(.+?))?\s*$/i.exec(line)
    if (!match) continue
    const [, kind, scope, used, resets] = match
    const id = kind.toLowerCase() === 'session' ? 'five_hour' : !scope || /all models/i.test(scope) ? 'seven_day' : `seven_day_${scope.trim().toLowerCase()}`
    if (id !== 'five_hour' && id !== 'seven_day' && !MODEL_WEEK.test(id)) continue
    windows.push(makeWindow(id, Number(used), resets ? parseResetTime(resets, now) : undefined))
  }
  return sortWindows(windows)
}

/** "Nov 22 at 12am", "Nov 24 at 5:30pm", "8:40pm", "Nov 24", each maybe followed by "(Europe/Paris)": the next such moment. */
export function parseResetTime(text: string, now: number): number | undefined {
  const clean = text.replace(/\([^)]*\)/g, '').trim()
  const date = /\b([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2})\b/.exec(clean)
  const time = /\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i.exec(clean)
  if (!date && !time) return undefined
  let hours = 0
  let minutes = 0
  if (time) {
    hours = Number(time[1]) % 12 + (time[3].toLowerCase() === 'pm' ? 12 : 0)
    minutes = Number(time[2] ?? 0)
  }
  const today = new Date(now)
  if (date) {
    const month = MONTHS.indexOf(date[1].toLowerCase())
    if (month < 0) return undefined
    const at = new Date(today.getFullYear(), month, Number(date[2]), hours, minutes)
    // "Jan 2" read on Dec 30 is next year's.
    if (at.getTime() < now - 2 * DAY) at.setFullYear(at.getFullYear() + 1)
    return at.getTime()
  }
  const at = new Date(today.getFullYear(), today.getMonth(), today.getDate(), hours, minutes)
  if (at.getTime() <= now) at.setDate(at.getDate() + 1)
  return at.getTime()
}

/** What `/usage` says when there's no plan to show: Claude Code is on an API key, or not signed in. */
export function claudeUsageAbsent(text: string): boolean {
  return /not logged in|please run \/login|api key|api usage billing|console account/i.test(text)
}

// —— Codex ——

interface CodexWindow {
  usedPercent?: unknown
  windowDurationMins?: unknown
  resetsAt?: unknown
}

/** `account/rateLimits/read`'s `rateLimits` snapshot (codex 0.139): primary and secondary windows, each optional. */
export function readCodexSnapshot(snapshot: unknown): ClaudeReading {
  const s = (snapshot ?? {}) as { primary?: CodexWindow | null; secondary?: CodexWindow | null; rateLimitReachedType?: unknown }
  const windows: LimitWindow[] = []
  for (const [slot, window] of [['primary', s.primary], ['secondary', s.secondary]] as const) {
    if (!window || typeof window.usedPercent !== 'number') continue
    const minutes = typeof window.windowDurationMins === 'number' ? window.windowDurationMins : undefined
    const id = minutes === 300 ? 'five_hour' : minutes === 60 * 24 * 7 ? 'seven_day' : minutes ? `window_${minutes}` : slot === 'primary' ? 'five_hour' : 'seven_day'
    windows.push(makeWindow(id, window.usedPercent, toMs(window.resetsAt)))
  }
  return { windows: sortWindows(windows), limited: s.rateLimitReachedType != null }
}

/** Codex errors that mean there's no ChatGPT plan to read: not signed in, or signed in with an API key. */
export function codexLimitsAbsent(message: string): boolean {
  return /authentication required|not logged in|log ?in required|sign ?in required|api key/i.test(message)
}

// —— Words ——

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/** "2h 10m", "45m", "3d 4h": how long until a moment. */
export function untilPhrase(ms: number): string {
  if (ms < MINUTE) return 'under a minute'
  const days = Math.floor(ms / DAY)
  const hours = Math.floor((ms % DAY) / HOUR)
  const minutes = Math.floor((ms % HOUR) / MINUTE)
  if (days) return hours ? `${days}d ${hours}h` : `${days}d`
  if (hours) return minutes ? `${hours}h ${minutes}m` : `${hours}h`
  return `${minutes}m`
}

/** When a window resets, as a Mac would say it: "8:40 PM", "tomorrow 12:00 AM", "Mon 5:00 PM", "Nov 30". */
export function resetPhrase(resetsAt: number, now: number, locale?: string): string {
  const at = new Date(resetsAt)
  const time = at.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' })
  const days = dayIndex(at) - dayIndex(new Date(now))
  if (days <= 0) return time
  if (days === 1) return `tomorrow ${time}`
  if (days < 7) return `${at.toLocaleDateString(locale, { weekday: 'short' })} ${time}`
  return at.toLocaleDateString(locale, { month: 'short', day: 'numeric' })
}

const dayIndex = (date: Date) => Math.round(new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime() / DAY)

/** "just now", "3 min ago", "2 h ago": how fresh the numbers are. */
export function agoPhrase(readAt: number, now: number): string {
  const ms = Math.max(0, now - readAt)
  if (ms < MINUTE) return 'just now'
  if (ms < HOUR) return `${Math.floor(ms / MINUTE)} min ago`
  return `${Math.floor(ms / HOUR)} h ago`
}

/** A window in a sentence: "the 5-hour limit", "the weekly limit", "the weekly Fable limit". */
export function windowPhrase(window: LimitWindow): string {
  if (window.id === 'five_hour') return 'the 5-hour limit'
  if (window.id === 'seven_day') return 'the weekly limit'
  const model = MODEL_WEEK.exec(window.id)?.[1]
  return model ? `the weekly ${capitalise(model)} limit` : `the ${window.label.toLowerCase()} limit`
}

/** What a notice says about a window running low: its title and body. */
export function lowNotice(provider: LimitProvider, window: LimitWindow, now: number, limited = false): { title: string; body: string } {
  const name = PROVIDER_NAMES[provider]
  const left = leftPercent(window, now)
  const reset = window.resetsAt !== undefined && window.resetsAt > now ? ` It resets ${resetPhrase(window.resetsAt, now)}.` : ''
  if (limited || left === 0) return { title: `${name} reached ${windowPhrase(window)}`, body: `Agents on ${name} wait until it resets.${reset}` }
  return {
    title: levelOf(left) === 'critical' ? `${name} is almost out` : `${name} is running low`,
    body: `${left}% of ${windowPhrase(window)} left.${reset}`,
  }
}

/** A Claude account's limits: its own reading, or for the active account the Claude entry. */
export function accountLimits(limits: UsageLimits, account: string, active: string): ProviderLimits | undefined {
  return limits.accounts?.[account] ?? (account === active ? limits.providers.find((p) => p.provider === 'claude') : undefined)
}

/** An account's usage in a few words, for a picker's row: "38% left · 5 hours", "Limit reached · resets 4:10 PM". */
export function usageSummary(limits: ProviderLimits | undefined, now: number): { text: string; level?: LimitLevel; left?: number } {
  if (!limits) return { text: 'Usage not read yet' }
  if (limits.state === 'absent') return { text: 'Not signed in' }
  if (limits.state === 'unreadable') return { text: 'Couldn’t read the usage' }
  const window = tightest(limits, now)
  const left = limits.limited ? 0 : window ? leftPercent(window, now) : undefined
  if (left === undefined) return { text: 'No limits reported' }
  if (left === 0) {
    const resetsAt = limitResetsAt(limits, now)
    return { text: resetsAt === undefined ? 'Limit reached' : `Limit reached · resets ${resetPhrase(resetsAt, now)}`, level: 'critical', left }
  }
  return { text: `${left}% left · ${window!.label}`, level: levelOf(left), left }
}

/**
 * An account's row in the usage dropdown: its windows in a line ("5 hours 82% left · Week 69% left"; a model's week only
 * once it runs low), or when a limit stops it, when that resets.
 */
export function usageLine(limits: ProviderLimits | undefined, now: number): string {
  const summary = usageSummary(limits, now)
  if (!limits || limits.state !== 'ok' || summary.left === 0 || summary.left === undefined) return summary.text
  const shown = limits.windows.filter((w) => !MODEL_WEEK.test(w.id) || leftPercent(w, now) <= LOW_LEFT)
  return shown.map((w) => `${w.label} ${leftPercent(w, now)}% left`).join(' · ')
}

/**
 * When agents on a provider can go on: the reset of the window that's used up (the latest, when several are), or with
 * none used up, the tightest window's. Undefined when no reset is known.
 */
export function limitResetsAt(limits: ProviderLimits, now: number): number | undefined {
  const future = (w: LimitWindow) => w.resetsAt !== undefined && w.resetsAt > now
  const out = limits.windows.filter((w) => future(w) && leftPercent(w, now) === 0)
  if (out.length) return Math.max(...out.map((w) => w.resetsAt!))
  const window = tightest({ ...limits, windows: limits.windows.filter(future) }, now)
  return window?.resetsAt
}

/**
 * The line under the accounts in the usage dropdown: that Scop never moves new work to another account by itself
 * (shared/accounts.ts), and, when the active account runs low or is out, when it resets.
 */
export function switchNote(account: string, limits: ProviderLimits | undefined, now: number): string {
  const rule = 'Tanomu never switches accounts by itself.'
  if (!limits || limits.state !== 'ok') return `${rule} New work stays on ${account} until you pick another.`
  const window = tightest(limits, now)
  const left = limits.limited ? 0 : window ? leftPercent(window, now) : 100
  if (levelOf(left) === 'ok') return `${rule} New work stays on ${account} until you pick another.`
  const resetsAt = limitResetsAt(limits, now)
  const when = resetsAt === undefined ? '' : ` ${resetPhrase(resetsAt, now)}${resetsAt - now < DAY ? `, in ${untilPhrase(resetsAt - now)}` : ''}`
  if (left === 0) return `${account} is at its limit${when ? ` until${when}` : ''}. ${rule} Pick another account for new work, or wait.`
  return `${account} has ${left}% left${when ? `, and ${window ? windowPhrase(window) : 'it'} resets${when}` : ''}. ${rule}`
}

/** The notice for a window that just ran low, once per window per level per reset. */
export function lowNoticeKey(provider: LimitProvider, window: LimitWindow, level: LimitLevel): string {
  return `${provider}:${window.id}:${window.resetsAt ?? ''}:${level}`
}

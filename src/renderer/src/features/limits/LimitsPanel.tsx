import type { ReactNode } from 'react'
import { activeAccount, hasSeveralAccounts } from '@shared/accounts'
import { useScop } from '@/state/store'
import { IconButton, Shortcut, Tooltip } from '@/ds'
import { Check, Plus, RefreshCw } from '@/ds/icons'
import { useNow } from '@/features/board/time'
import { ADD_ACCOUNT_BINDING, NEXT_ACCOUNT_BINDING, addAccount, makeActive, signInAccount, useAccountUi } from '@/features/accounts'
import { PROVIDER_NAMES, accountLimits, agoPhrase, leftPercent, levelOf, resetPhrase, shownProviders, switchNote, tightestProvider, usageLine, untilPhrase, type LimitLevel, type LimitWindow, type ProviderLimits } from '@shared/limits'
import { refreshLimits, setLimitsOpen, useLimits } from './limitsStore'
import { useAccountUsage, type AccountUsage } from './accountUsage'
import './LimitsPanel.css'

const DAY = 24 * 3_600_000

/**
 * How much is left before the Claude and Codex plan limits: per signed-in provider, every window, what's left and when
 * it resets. It lives in the machine dropdown at the window's bottom left, under the machines it applies to. Nothing until main has
 * answered, and nothing when neither provider is set up.
 *
 * With several Claude accounts it is also where new work's account is picked: each account's usage, the one new work
 * and the Delegate run on marked, and one click to move them to another. Scop never moves them by itself
 * (shared/accounts.ts), and the line under the accounts says so. With one account it offers to add another.
 */
export function LimitsPanel({ refreshShortcut }: { refreshShortcut?: string }) {
  const limits = useLimits((s) => s.limits)
  const loaded = useLimits((s) => s.loaded)
  const refreshing = useLimits((s) => s.refreshing)
  const several = useScop((s) => hasSeveralAccounts(s.settings))
  const now = useNow(30_000)
  const providers = shownProviders(limits)
  if (!loaded || (!providers.length && !several)) return null
  const codex = providers.find((p) => p.provider === 'codex')
  const claude = providers.find((p) => p.provider === 'claude')
  const header = (
    <div className="limits-panel__header">
      <span className="limits-panel__title">Plan usage</span>
      <Tooltip label="Read again" shortcut={refreshShortcut}>
        <IconButton size="sm" label="Read plan usage again" icon={<RefreshCw />} className="limits-panel__refresh" data-spinning={refreshing || undefined} onClick={() => void refreshLimits(true)} />
      </Tooltip>
    </div>
  )
  return (
    <div className="limits-panel">
      {several ? (
        <ClaudeAccounts now={now} header={header} />
      ) : (
        <>
          {header}
          {claude && (
            <>
              <ProviderSection limits={claude} name={PROVIDER_NAMES.claude} now={now} />
              <AddAccount />
            </>
          )}
        </>
      )}
      {codex && <ProviderSection limits={codex} name={PROVIDER_NAMES.codex} now={now} />}
    </div>
  )
}

function ProviderSection({ limits, name, now }: { limits: ProviderLimits; name: string; now: number }) {
  return (
    <section className="limits-panel__provider" aria-label={name}>
      <div className="limits-panel__provider-head">
        <span className="limits-panel__provider-name">{name}</span>
        {limits.state === 'ok' && limits.readAt !== undefined && <span className="limits-panel__ago">{limits.limited ? 'Limit reached' : `Updated ${agoPhrase(limits.readAt, now)}`}</span>}
      </div>
      <Windows limits={limits} now={now} />
    </section>
  )
}

function Windows({ limits, now }: { limits: ProviderLimits | undefined; now: number }) {
  if (limits?.state === 'ok') return <>{limits.windows.map((w) => <WindowRow key={w.id} window={w} now={now} />)}</>
  const quiet = !limits ? 'Not read yet.' : limits.state === 'absent' ? 'Not signed in.' : (limits.reason ?? "Couldn't read the usage just now.")
  return <p className="limits-panel__quiet">{quiet}</p>
}

/**
 * Several Claude accounts: a list to pick new work's account from, like the machines above it (each one's ring and its
 * usage in a line, the active one checked) and the line that says Scop never switches by itself; then, under plan
 * usage, the active account's windows in full. Rows keep Settings' order, so a pick never moves one under the pointer.
 */
function ClaudeAccounts({ now, header }: { now: number; header: ReactNode }) {
  const usage = useAccountUsage()
  const active = usage.find((u) => u.active) ?? usage[0]
  return (
    <>
      <div className="limits-accounts" role="group" aria-label="New work runs on">
        <div className="limits-panel__label">New work runs on</div>
        {usage.map((u) => (
          <AccountRow key={u.account.id} usage={u} count={usage.length} now={now} />
        ))}
        <p className="limits-panel__note">{switchNote(active.account.name, active.limits, now)}</p>
      </div>
      <div className="limits-panel__separator" role="separator" />
      {header}
      <ProviderSection limits={active.limits ?? { provider: 'claude', state: 'unreadable', windows: [], reason: 'Not read yet.' }} name={`Claude · ${active.account.name}`} now={now} />
    </>
  )
}

/** One account: picking it moves new work and the Delegate there; one that isn't signed in signs in instead. */
function AccountRow({ usage: { account, active, limits, summary }, count, now }: { usage: AccountUsage; count: number; now: number }) {
  const nextBinding = useScop((s) => s.settings.keybindings['account.next'] ?? NEXT_ACCOUNT_BINDING) || undefined
  const signingIn = useAccountUi((s) => s.busy[account.id] === 'signIn')
  const signIn = limits?.state === 'absent' && !active
  const label = active ? `New work and the Delegate run on ${account.name}` : signIn ? `Sign in to ${account.name}` : `Run new work and the Delegate on ${account.name}`
  const pick = () => {
    if (active) return
    if (signIn) void signInAccount(account.id)
    else makeActive(account.id, true)
  }
  return (
    // With two accounts, ⌘⇧A does the same: it moves new work to the other one.
    <Tooltip label={label} shortcut={!active && !signIn && count === 2 ? nextBinding : undefined} side="right">
      <button type="button" className="limits-account" aria-current={active || undefined} aria-label={`${account.name}: ${usageLine(limits, now)}`} onClick={pick}>
        <MachineRing limit={summary.left !== undefined ? { level: summary.level ?? 'ok', left: summary.left } : undefined} dot={false} />
        <span className="limits-account__name truncate">{account.name}</span>
        {active ? <Check className="limits-account__check" /> : <span />}
        <span className="limits-account__sub truncate" data-level={summary.level}>
          {signIn ? (signingIn ? 'Signing in…' : 'Not signed in · Sign in…') : usageLine(limits, now)}
        </span>
      </button>
    </Tooltip>
  )
}

/** With a single Claude account: where another one is added (Settings › Accounts, then Anthropic's sign-in page). A menu row. */
function AddAccount() {
  const binding = useScop((s) => s.settings.keybindings['account.add'] ?? ADD_ACCOUNT_BINDING)
  return (
    <button
      type="button"
      className="limits-panel__add"
      onClick={() => {
        setLimitsOpen(false)
        addAccount()
      }}
    >
      <Plus size={14} />
      <span>Add a Claude account…</span>
      {binding && <Shortcut binding={binding} />}
    </button>
  )
}

/**
 * The plan with the least left, low or not, with what to say about it: the machine button's ring and its tooltip.
 * Undefined until a provider's numbers can be read.
 */
export function useTightestLimit(): { level: LimitLevel; left: number; label: string } | undefined {
  const limits = useLimits((s) => s.limits)
  const settings = useScop((s) => s.settings)
  const now = useNow(30_000)
  // The active account's own reading, at once when new work moves to another (main's snapshot follows a moment later).
  const active = activeAccount(settings).id
  const providers = limits.providers.map((p) => (p.provider === 'claude' ? (accountLimits(limits, active, active) ?? p) : p))
  const tight = tightestProvider(shownProviders({ providers }), now)
  if (!tight) return undefined
  const name = tight.provider === 'claude' && hasSeveralAccounts(settings) ? `Claude · ${activeAccount(settings).name}` : PROVIDER_NAMES[tight.provider]
  return { level: tight.level, left: tight.left, label: tight.left === 0 ? `${name} limit reached` : `${name} ${tight.left}% left` }
}

/**
 * The machine button's mark: a ring of what's left of the tightest plan, with a status dot inside only when the
 * machine isn't simply online (pairing or offline); a healthy machine shows the ring alone. No number: the ring
 * empties, amber when low and red when nearly out, and the tooltip and the dropdown say the share. Before any plan
 * can be read the ring is only its track.
 */
export function MachineRing({ status, limit, dot = true }: { status?: string; limit?: { level: LimitLevel; left: number }; dot?: boolean }) {
  const r = 7.75
  const c = 2 * Math.PI * r
  return (
    <span className="machine-ring" data-level={limit?.level}>
      <svg className="machine-ring__svg" viewBox="0 0 18 18" aria-hidden>
        <circle cx="9" cy="9" r={r} />
        {limit && <circle cx="9" cy="9" r={r} strokeDasharray={c} strokeDashoffset={c * (1 - limit.left / 100)} transform="rotate(-90 9 9)" />}
      </svg>
      {dot && status !== 'online' && <span className="machine-ring__dot" data-status={status} />}
    </span>
  )
}

function WindowRow({ window, now }: { window: LimitWindow; now: number }) {
  const left = leftPercent(window, now)
  const reset = window.resetsAt !== undefined && window.resetsAt > now ? window.resetsAt : undefined
  return (
    <div className="limits-row" data-level={levelOf(left)}>
      <span className="limits-row__label">{window.label}</span>
      <span className="limits-row__left">{left}% left</span>
      <span className="limits-row__bar" role="meter" aria-label={`${window.label}: ${left}% left`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={left}>
        <span style={{ ['--left' as string]: `${left}%` }} />
      </span>
      <span className="limits-row__reset">{reset ? `Resets ${resetPhrase(reset, now)}${reset - now < DAY ? ` · in ${untilPhrase(reset - now)}` : ''}` : ''}</span>
    </div>
  )
}

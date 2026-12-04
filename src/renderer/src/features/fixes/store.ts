import { create } from 'zustand'
import { fixKey, type Fix, type FixResult } from '@shared/fixes'
import { bridge } from '@/bridge'
import { hasSeveralAccounts } from '@shared/accounts'
import { useScop } from '@/state/store'
import { addAccount, refreshShownAccounts } from '@/features/accounts/accounts'
import { openCleanup } from '@/features/cleanup/store'

/** ⌘⇧F runs the fix shown last: the Sign in under the error you're looking at. */
export const FIX_BINDING = 'mod+shift+f'

/** `at`: when it finished, so an error raised after a sign-in offers the button again. */
export type FixState = { phase: 'busy'; text?: string } | { phase: 'done'; outcome: FixResult['outcome']; at: string } | { phase: 'failed'; message: string; at: string }

/** What a button for an error raised at `since` shows: a finish from before the error doesn't count. */
export function fixStateSince(state: FixState | undefined, since: string | undefined): FixState | undefined {
  if (!state || state.phase === 'busy' || !since) return state
  return state.at >= since ? state : undefined
}

interface Shown {
  token: number
  fix: Fix
  since?: string
}

/**
 * Fixes in flight and on screen. Keyed by what they fix (fixKey), so two Sign in buttons for
 * Claude (a task's and the Delegate's) show the same sign-in, and finishing one finishes both.
 */
export const useFixes = create<{
  states: Record<string, FixState>
  shown: Shown[]
  /** A Switch account… whose menu ⌘⇧F asked to open: its button opens it (SwitchAccountFix). */
  picking?: Fix
}>(() => ({ states: {}, shown: [] }))

const setState = (key: string, state: FixState | undefined) =>
  useFixes.setState((s) => {
    const states = { ...s.states }
    if (state) states[key] = state
    else delete states[key]
    return { states }
  })

let progressHooked = false
function hookProgress() {
  if (progressHooked) return
  progressHooked = true
  bridge.fixes.onProgress(({ kind, text }) => {
    if (useFixes.getState().states[kind]?.phase === 'busy') setState(kind, { phase: 'busy', text })
  })
}

/** Carries the fix out; a second call while it runs waits for the same one. */
export async function runFix(fix: Fix): Promise<FixResult> {
  hookProgress()
  // A full disk: the clean-up opens in the window, where the user picks what goes.
  if (fix.kind === 'clean-up') {
    openCleanup()
    return { outcome: 'opened' }
  }
  // A usage limit: the user picks the account, in the button's menu (SwitchAccountFix); with one account, adds one.
  if (fix.kind === 'switch-account') {
    if (hasSeveralAccounts(useScop.getState().settings)) useFixes.setState({ picking: fix })
    else addAccount()
    return { outcome: 'opened' }
  }
  const key = fixKey(fix)
  if (useFixes.getState().states[key]?.phase === 'busy') return { outcome: 'failed', message: 'Already running.' }
  setState(key, { phase: 'busy' })
  const result = await bridge.fixes.run(fix).catch((error: Error): FixResult => ({ outcome: 'failed', message: error.message }))
  const at = new Date().toISOString()
  setState(key, result.outcome === 'failed' ? { phase: 'failed', message: result.message ?? 'That didn’t work.', at } : { phase: 'done', outcome: result.outcome, at })
  // Settings › Accounts shows who each Claude account is signed in as; a sign-in may have just changed it.
  if (fix.kind === 'claude-sign-in') refreshShownAccounts()
  // A page that opened has nothing to report back: the button is ready again for the next time.
  if (result.outcome === 'opened') window.setTimeout(() => useFixes.getState().states[key]?.phase === 'done' && setState(key, undefined), 2_000)
  return result
}

/** A fix the user carried out in the window (an account picked): its button says it worked and offers the retry. */
export function markFixDone(fix: Fix): void {
  setState(fixKey(fix), { phase: 'done', outcome: 'done', at: new Date().toISOString() })
}

let tokens = 0

/** A button showing a fix registers it, so ⌘⇧F knows what's on screen. Returns the unregister. */
export function showFix(fix: Fix, since?: string): () => void {
  const token = ++tokens
  useFixes.setState((s) => ({ shown: [...s.shown, { token, fix, since }] }))
  return () => useFixes.setState((s) => ({ shown: s.shown.filter((entry) => entry.token !== token) }))
}

/** The fix ⌘⇧F runs: the newest one on screen that isn't running or done. */
export function pendingFix({ shown, states } = useFixes.getState()): Fix | undefined {
  for (let i = shown.length - 1; i >= 0; i--) {
    const phase = fixStateSince(states[fixKey(shown[i].fix)], shown[i].since)?.phase
    if (phase !== 'busy' && phase !== 'done') return shown[i].fix
  }
  return undefined
}

export const canFix = () => !!pendingFix()
export const fixShown = () => {
  const fix = pendingFix()
  if (fix) void runFix(fix)
}

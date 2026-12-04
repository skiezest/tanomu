import { create } from 'zustand'
import { EMPTY_LIMITS, type UsageLimits } from '@shared/limits'
import { bridge } from '@/bridge'

interface LimitsState {
  limits: UsageLimits
  /** Main has answered once: until then the top bar shows nothing rather than a guess. */
  loaded: boolean
  /** The machine dropdown at the window's bottom left, which holds the plan usage. */
  open: boolean
  refreshing: boolean
}

/** Plan limits as main reports them (bridge.limits), live. */
export const useLimits = create<LimitsState>(() => ({ limits: EMPTY_LIMITS, loaded: false, open: false, refreshing: false }))

let started = false

/** Reads the limits once and follows main's changes from then on. Main reads them by itself: nothing here polls. */
export function startLimits(): void {
  if (started) return
  started = true
  bridge.limits.onChange((limits) => useLimits.setState({ limits, loaded: true }))
  void bridge.limits.read().then((limits) => useLimits.setState((s) => (s.loaded ? s : { limits, loaded: true })))
}

/** Reads again: the ones over a minute old, or all of them when asked by the user. */
export async function refreshLimits(force = false): Promise<void> {
  useLimits.setState({ refreshing: true })
  try {
    useLimits.setState({ limits: await bridge.limits.refresh(force), loaded: true })
  } catch {
    // Main records what went wrong in the provider's state; nothing to add here.
  } finally {
    useLimits.setState({ refreshing: false })
  }
}

export function setLimitsOpen(open: boolean): void {
  useLimits.setState({ open })
  if (open) void refreshLimits()
}

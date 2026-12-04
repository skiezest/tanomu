/*
 * Shipping concerns the UI and main process share: app updates, the licence
 * and what each plan unlocks. Plain JSON, like the rest of src/shared.
 */

export type UpdateChannel = 'stable' | 'beta'

export interface UpdatePreferences {
  /** Check in the background and download updates as soon as they're out. */
  automatic: boolean
  channel: UpdateChannel
}

export type UpdateState =
  /** This build has no update feed (development, or a local build made without one). */
  | { kind: 'unavailable'; reason: string }
  | { kind: 'idle'; checkedAt?: string }
  | { kind: 'checking' }
  | { kind: 'available'; version: string; notes?: string }
  | { kind: 'downloading'; version: string; percent: number }
  /** Downloaded and verified; installs on the next restart or quit. */
  | { kind: 'ready'; version: string; notes?: string }
  /** Restart to update was chosen while agents were mid-run: it restarts the moment the last one finishes. */
  | { kind: 'waiting'; version: string; notes?: string; agents: number }
  | { kind: 'error'; message: string; checkedAt?: string }

export interface UpdateStatus {
  version: string
  preferences: UpdatePreferences
  state: UpdateState
}

/**
 * What Restart to update does with `agents` mid-run: restart, or wait for them. An update never
 * cuts an agent off unless the user says so (`now`, the Restart now button); the install script
 * waits for agents the same way. Undefined when there's nothing to restart into.
 */
export function restartStep(state: UpdateState, agents: number, now = false): 'restart' | 'wait' | undefined {
  if (state.kind !== 'ready' && state.kind !== 'waiting') return undefined
  return now || agents <= 0 ? 'restart' : 'wait'
}

export const DEFAULT_UPDATE_PREFERENCES: UpdatePreferences = { automatic: true, channel: 'stable' }

/** Things a paid plan can unlock. Nothing is gated yet: every plan gets everything while Scop is in beta. */
export type Feature = 'unlimited-agents' | 'remote-devices' | 'delegate' | 'stage'

export type Plan = 'free' | 'pro'

export const PLAN_FEATURES: Record<Plan, readonly Feature[]> = {
  free: ['unlimited-agents', 'remote-devices', 'delegate', 'stage'],
  pro: ['unlimited-agents', 'remote-devices', 'delegate', 'stage'],
}

/** What a licence key carries, signed by the licence server. */
export interface LicencePayload {
  /** Format version. */
  v: 1
  /** The licence's id at the payment provider, for support and revocation. */
  id: string
  plan: Plan
  /** Who bought it, shown in Settings. */
  name?: string
  email?: string
  issuedAt: string
  /** When the licence stops working; absent for a perpetual licence. */
  expiresAt?: string
}

export type LicenceStatus =
  | { kind: 'free' }
  | { kind: 'licensed'; licence: LicencePayload }
  | { kind: 'expired'; licence: LicencePayload }
  /** This build can't check keys (no public key built in), so it runs everything as free. */
  | { kind: 'unconfigured' }

export function planOf(status: LicenceStatus): Plan {
  return status.kind === 'licensed' ? status.licence.plan : 'free'
}

export function hasFeature(status: LicenceStatus, feature: Feature): boolean {
  return PLAN_FEATURES[planOf(status)].includes(feature)
}

export interface AppInfo {
  name: string
  version: string
  /** Whether this is a packaged build (as opposed to `npm run dev`). */
  packaged: boolean
}

/*
 * Installing Scop from its own source checkout (scripts/install-scop.mjs), from inside Scop. Only a copy
 * built by that script, or a development build, knows a checkout; a release from the update feed shows none of it.
 */

/** Where this copy of Scop was built from, and what that checkout has now. */
export interface BuildSource {
  /** The checkout the installer builds from. */
  checkout: string
  /** What this copy was built from. Absent in a development build, which runs the checkout itself. */
  built?: { commit: string; branch: string; dirty: boolean; at: string }
  /** The checkout's branch and commit now. */
  branch: string
  head: string
  /** The newest few commits the checkout has that this copy doesn't, newest first. */
  ahead: { sha: string; subject: string }[]
  /** How many there are in all; undefined when the build's commit isn't in the checkout any more. */
  aheadCount?: number
  /** Uncommitted changes in the checkout, which an install builds too. */
  dirty: boolean
}

/** The installer's steps, in order. */
export type InstallStep = 'checks' | 'build' | 'sign' | 'wait' | 'notice' | 'quit' | 'swap' | 'open'

export type InstallState =
  | { kind: 'idle' }
  | {
      kind: 'running'
      step: InstallStep
      /** Agents mid-run that the install waits for, during 'wait'. */
      agents?: number
      /** When Scop quits, during 'notice'. */
      restartAt?: string
      /** The installer's latest line of output. */
      line?: string
      startedAt: string
    }
  /** A development build installed the app without quitting itself. */
  | { kind: 'installed'; at: string }
  /** `detail` is the first error the tools printed (a type error, a failed test), when there was one. */
  | { kind: 'failed'; message: string; detail?: string; at: string }

export interface InstallStatus {
  /** Undefined when this copy has no checkout to build from (a release), or when `problem` says why it can't use it. */
  source?: BuildSource
  /** Why a known checkout can't be built from right now. */
  problem?: string
  state: InstallState
}

/** Steps before anything is replaced or quit, which Cancel can still stop. */
export function canCancelInstall(state: InstallState): boolean {
  return state.kind === 'running' && (state.step === 'checks' || state.step === 'build' || state.step === 'sign' || state.step === 'wait' || state.step === 'notice')
}

/** Steps where "Restart now" skips the rest of the wait. */
export function canHurryInstall(state: InstallState): boolean {
  return state.kind === 'running' && (state.step === 'wait' || state.step === 'notice')
}

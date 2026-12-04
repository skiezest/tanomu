import type { ScopBridge } from '@shared/bridge'
import { DEFAULT_UPDATE_PREFERENCES, restartStep, type UpdateStatus } from '@shared/release'

type Release = ScopBridge['release']

const NOTES = 'Faster board, and a calmer review page.'
/** How long each simulated agent takes to finish while Restart to update waits. */
const AGENT_EVERY = 6_000

/**
 * The browser preview's stand-in for app updates. By default the web version has none. `?update` in
 * the address simulates a downloaded release, so Restart to update can be tried and screenshotted:
 * it waits for two simulated agents (`?update=1` for one), counting down as each finishes, and
 * "restarts" by going back to up to date.
 */
export function createWebUpdates(): Pick<Release, 'updateStatus' | 'checkForUpdates' | 'installUpdate' | 'cancelUpdateRestart' | 'setUpdatePreferences' | 'onUpdate'> {
  const param = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('update')
  const simulated = param !== null
  let agents = Number(param) > 0 ? Number(param) : 2
  let status: UpdateStatus = simulated
    ? { version: '0.1.0', preferences: DEFAULT_UPDATE_PREFERENCES, state: { kind: 'ready', version: '0.2.0', notes: NOTES } }
    : { version: 'web', preferences: DEFAULT_UPDATE_PREFERENCES, state: { kind: 'unavailable', reason: 'The web version is always current.' } }
  const listeners = new Set<(status: UpdateStatus) => void>()
  let timer: ReturnType<typeof setInterval> | undefined
  const set = (next: UpdateStatus) => {
    status = next
    for (const listener of listeners) listener(status)
    return status
  }
  const restarted = () => {
    clearInterval(timer)
    timer = undefined
    return set({ ...status, version: '0.2.0', state: { kind: 'idle', checkedAt: new Date().toISOString() } })
  }

  return {
    updateStatus: async () => status,
    checkForUpdates: async () => status,
    async installUpdate(now) {
      const { state } = status
      const step = restartStep(state, agents, now)
      if (!step || (state.kind !== 'ready' && state.kind !== 'waiting')) throw new Error('No update is ready to install.')
      if (step === 'restart') return restarted()
      timer ??= setInterval(() => {
        agents = Math.max(0, agents - 1)
        const current = status.state
        if (current.kind !== 'waiting') return
        if (agents === 0) restarted()
        else set({ ...status, state: { ...current, agents } })
      }, AGENT_EVERY)
      return set({ ...status, state: { kind: 'waiting', version: state.version, notes: state.notes, agents } })
    },
    async cancelUpdateRestart() {
      clearInterval(timer)
      timer = undefined
      const { state } = status
      return state.kind === 'waiting' ? set({ ...status, state: { kind: 'ready', version: state.version, notes: state.notes } }) : status
    },
    setUpdatePreferences: async (preferences) => set({ ...status, preferences }),
    onUpdate(listener) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
  }
}

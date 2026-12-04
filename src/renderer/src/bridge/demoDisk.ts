import type { ScopBridge } from '@shared/bridge'
import { sortItems, spaceLevel, type CleanupItem, type CleanupProposal, type DiskSpace, type SpaceReport } from '@shared/cleanup'

const GB = 1e9
const MB = 1e6
const HOME = '/Users/you'
const merged = 'branch merged into main, nothing uncommitted'

/** What the browser build's clean-up finds: Scop's usual leftovers after a few weeks of tasks. */
const DEMO_ITEMS: CleanupItem[] = [
  { id: `${HOME}/.scop/worktrees/focus-ios/scop-foc-12-onboarding-paywall`, kind: 'worktree', group: 'worktrees', label: 'FOC-12 · Onboarding paywall', reason: `Task done; ${merged}`, bytes: 2.84 * GB, safe: true },
  { id: `${HOME}/.scop/worktrees/focus-ios/scop-foc-9-widget-timeline`, kind: 'worktree', group: 'worktrees', label: 'FOC-9 · Widget timeline', reason: `Task done; ${merged}`, bytes: 1.92 * GB, safe: true },
  { id: `${HOME}/.scop/worktrees/focus-ios/scop-foc-15-dark-mode-icons`, kind: 'worktree', group: 'worktrees', label: 'FOC-15 · Dark mode icons', reason: `Task canceled; ${merged}`, bytes: 640 * MB, safe: true },
  { id: `${HOME}/.scop/worktrees/focus-ios/scop-foc-18-streaks-screen`, kind: 'worktree', group: 'worktrees', label: 'FOC-18 · Streaks screen', reason: `Task still in Review; ${merged}. Its agent makes a fresh one if it runs again`, bytes: 1.31 * GB, safe: false },
  { id: `${HOME}/.scop/worktrees/focus-ios/scop-foc-21-session-sync/build`, kind: 'build-output', group: 'build', label: 'build in FOC-21', reason: 'Build output git ignores; the next build makes it again', bytes: 912 * MB, safe: true },
  { id: `${HOME}/.scop/worktrees/focus-ios/scop-foc-21-session-sync/node_modules`, kind: 'dependencies', group: 'build', label: 'node_modules in FOC-21', reason: 'Installed packages; the task needs them installed again before it runs', bytes: 486 * MB, safe: false },
  { id: `${HOME}/Developer/focus-ios/dist`, kind: 'build-output', group: 'build', label: 'dist in Focus', reason: 'Built app bundles git ignores; the next build makes them again', bytes: 1.24 * GB, safe: true },
  { id: '/Applications/Tanomu (previous).app', kind: 'previous-app', group: 'scop', label: 'Tanomu (previous).app', reason: 'The build before this one, kept by the installer in case the new one didn’t open', bytes: 334 * MB, safe: true },
  { id: `${HOME}/Library/Developer/Xcode/DerivedData`, kind: 'cache', group: 'caches', label: 'Xcode DerivedData', reason: 'Xcode’s build cache; the next build of each app takes longer', bytes: 14.6 * GB, safe: false },
  { id: `${HOME}/.npm/_cacache`, kind: 'cache', group: 'caches', label: 'npm cache', reason: 'Packages npm downloaded; it fetches them again when needed', bytes: 3.1 * GB, safe: false },
]

/**
 * Disk space for the browser build and the demo: a Mac with plenty free, and a clean-up that finds
 * the usual leftovers. `?disk=low` or `?disk=critical` starts low and offers the clean-up a moment
 * after load (for screenshots of the notice); `?disk=empty` finds nothing to remove.
 */
export function createWebDisk(): ScopBridge['disk'] {
  const scenario = new URLSearchParams(window.location.search).get('disk')
  let space: DiskSpace = { total: 994.66 * GB, free: scenario === 'critical' ? 3.2 * GB : scenario === 'low' ? 11.8 * GB : 131.4 * GB }
  let items = scenario === 'empty' ? [] : sortItems(DEMO_ITEMS)
  const listeners = new Set<(report: SpaceReport) => void>()
  const report = (): SpaceReport => ({ space, level: spaceLevel(space) })
  if (scenario === 'low' || scenario === 'critical') window.setTimeout(() => listeners.forEach((listener) => listener(report())), 1500)

  return {
    space: async () => report(),
    async scan(): Promise<CleanupProposal> {
      await new Promise((done) => window.setTimeout(done, 900))
      return { space, items, skipped: scenario === 'empty' ? { unmerged: 3 } : { unmerged: 6, uncommitted: 2, running: 1 } }
    },
    async clean(ids) {
      await new Promise((done) => window.setTimeout(done, 1200))
      const removed = items.filter((item) => ids.includes(item.id))
      const freed = removed.reduce((sum, item) => sum + item.bytes, 0)
      items = items.filter((item) => !ids.includes(item.id))
      space = { ...space, free: space.free + freed }
      return { freed, space, removed: removed.map((item) => item.id), failed: [], worktrees: [] }
    },
    onLow(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

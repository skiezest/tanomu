import type { ScopBridge } from '@shared/bridge'
import type { BuildSource, InstallState, InstallStatus, InstallStep } from '@shared/release'

type Release = ScopBridge['release']
type Running = Extract<InstallState, { kind: 'running' }>

const HEAD = '9c858c5f17267f82f39167459c7356ed42cc20dc'

/** A Scop built a couple of hours ago from a checkout that has moved on since. */
const source = (): BuildSource => ({
  checkout: '/Users/you/scop',
  built: { commit: '30d35b5ca377b5af493ba2fc9b7b3e19ebdac6e1', branch: 'main', dirty: false, at: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString() },
  branch: 'main',
  head: HEAD,
  ahead: [
    { sha: '9c858c5', subject: 'Install from a Tanomu task: hand the swap to a helper that outlives the quitting app' },
    { sha: '2709739', subject: 'Drag and drop everywhere: board, tasks, maps, sidebar, settings' },
    { sha: 'c785de3', subject: 'Drag the window from the sidebar’s empty space' },
  ],
  aheadCount: 4,
  dirty: false,
})

/** What the simulated installer prints at each step, a line every `every` ms. */
const SCRIPT: { step: InstallStep; every: number; lines: string[] }[] = [
  {
    step: 'checks',
    every: 900,
    lines: [
      '> scop@0.1.0 typecheck',
      '> tsc --noEmit -p tsconfig.json',
      '✔ parses porcelain worktree lists (0.4ms)',
      '✔ reads the install script’s steps (0.2ms)',
      '✔ finds the helper the script hands over to (0.1ms)',
      '✔ merges a task branch into main (31ms)',
      'ℹ tests 418 · pass 418',
    ],
  },
  {
    step: 'build',
    every: 900,
    lines: ['vite v8.3.7 building for production…', '✓ 2140 modules transformed.', 'out/renderer/assets/index.js  1,912 kB', '• electron-builder  version=26.18.0', '• packaging  platform=darwin arch=arm64', '• building  target=dir'],
  },
  { step: 'sign', every: 600, lines: ['dist/mac-arm64/Tanomu.app: replacing existing signature'] },
]

/**
 * The browser preview's stand-in for Settings › About › Install: walks through the real installer's steps
 * (checks, build, sign, waiting for an agent, the restart notice) without touching anything, so the flow
 * can be tried and screenshotted. `?install-fails` in the address makes a test fail instead.
 */
export function createWebInstall(): Pick<Release, 'installStatus' | 'installBuild' | 'cancelInstall' | 'hurryInstall' | 'showInstallLog' | 'onInstall'> {
  const listeners = new Set<(status: InstallStatus) => void>()
  let current = source()
  let state: InstallState = { kind: 'idle' }
  let run = 0
  let hurry: (() => void) | undefined
  /** Restart now while waiting for agents goes straight to the restart, as the real script does. */
  let hurried = false

  const status = (): InstallStatus => ({ source: current, state })
  const set = (next: InstallState) => {
    state = next
    listeners.forEach((listener) => listener(status()))
  }
  const pause = (ms: number, id: number) =>
    new Promise<boolean>((done) => {
      const timer = window.setTimeout(() => done(id === run), ms)
      hurry = () => {
        window.clearTimeout(timer)
        done(id === run)
      }
    })

  async function simulate(id: number, now: boolean): Promise<void> {
    const startedAt = new Date().toISOString()
    let running: Running = { kind: 'running', step: 'checks', startedAt }
    const fails = new URLSearchParams(window.location.search).has('install-fails')
    for (const { step, every, lines } of SCRIPT) {
      running = { kind: 'running', step, startedAt }
      set(running)
      for (const line of lines) {
        if (!(await pause(every, id))) return
        if (fails && line.startsWith('✔ merges')) {
          const detail = '✖ merges a task branch into main (31ms)'
          set({ kind: 'failed', message: 'The typecheck or the tests failed, so nothing was installed.', detail, at: new Date().toISOString() })
          return
        }
        set((running = { ...running, line }))
      }
      if (!(await pause(every, id))) return
    }
    hurry = undefined
    hurried = now
    if (!now) {
      set({ kind: 'running', step: 'wait', agents: 1, startedAt })
      if (!(await pause(6000, id))) return
    }
    if (!hurried) {
      set({ kind: 'running', step: 'notice', restartAt: new Date(Date.now() + 10_000).toISOString(), startedAt })
      if (!(await pause(10_000, id))) return
    }
    set({ kind: 'running', step: 'quit', startedAt })
    if (!(await new Promise<boolean>((done) => window.setTimeout(() => done(id === run), 1500)))) return
    current = { ...current, built: { commit: HEAD, branch: 'main', dirty: false, at: new Date().toISOString() }, ahead: [], aheadCount: 0 }
    set({ kind: 'installed', at: new Date().toISOString() })
  }

  /** ?install-waiting: a task's agent ran the installer and its helper waits for two agents, as Scop finds it in the app. */
  async function simulateFromTask(id: number): Promise<void> {
    const startedAt = new Date().toISOString()
    hurried = false
    set({ kind: 'running', step: 'wait', agents: 2, startedAt })
    if (!(await pause(60_000, id)) || !hurried) return
    set({ kind: 'running', step: 'quit', startedAt })
    if (!(await new Promise<boolean>((done) => window.setTimeout(() => done(id === run), 1500)))) return
    current = { ...current, built: { commit: HEAD, branch: 'main', dirty: false, at: new Date().toISOString() }, ahead: [], aheadCount: 0 }
    set({ kind: 'installed', at: new Date().toISOString() })
  }
  if (new URLSearchParams(window.location.search).has('install-waiting')) window.setTimeout(() => void simulateFromTask(++run), 1500)

  return {
    installStatus: async () => status(),
    async installBuild(options) {
      if (state.kind === 'running') throw new Error('Tanomu is already being installed.')
      void simulate(++run, !!options?.now)
      return status()
    },
    async cancelInstall() {
      run++
      hurry?.()
      set({ kind: 'idle' })
      return status()
    },
    async hurryInstall() {
      if (state.kind === 'running' && (state.step === 'wait' || state.step === 'notice')) {
        hurried = true
        hurry?.()
        // Answer once the run has moved on, as main does, so the caller doesn't set the wait back.
        await new Promise((done) => window.setTimeout(done, 0))
      }
      return status()
    },
    showInstallLog: () => Promise.reject(new Error('The install log needs the Tanomu desktop app.')),
    onInstall(listener) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
  }
}

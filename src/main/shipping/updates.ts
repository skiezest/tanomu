import { app, powerMonitor } from 'electron'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import electronUpdater, { type UpdateInfo } from 'electron-updater'
import { DEFAULT_UPDATE_PREFERENCES, restartStep, type UpdatePreferences, type UpdateState, type UpdateStatus } from '@shared/release'
import { JsonFile } from '../json-file'
import { userDataPath } from '../paths'
import { log } from './log'

const { autoUpdater } = electronUpdater

const FIRST_CHECK_DELAY = 20_000
const CHECK_EVERY = 4 * 60 * 60 * 1000
/** While Restart to update waits for agents: how often it looks again. */
const WAIT_EVERY = 2_000

/*
 * App updates from a release feed: a plain folder of files on any static host (a GitHub
 * release by default, or a folder on a website), written by `npm run release`
 * (scripts/release-mac.mjs, see RELEASING.md). The feed's address is baked in at build time
 * into the app's app-update.yml (from release.config.json); builds without one (development,
 * installs from source, team builds) never update themselves. SCOP_UPDATE_URL at run time
 * overrides it, for testing a feed against a development build.
 *
 * The feed decides what users get: publishing a new latest-mac.yml ships a version,
 * a `stagingPercentage` in it rolls the version out to that share of Macs, and
 * beta-mac.yml is what the beta channel reads. Downloads are checked against the
 * sha512 in the feed and, by macOS, against the app's code signature.
 *
 * An update never cuts off a running agent: Restart to update with agents mid-run waits until the
 * last one finishes, the way scripts/install-scop.mjs waits before swapping the app, unless the
 * user presses Restart now (agents then stop cleanly and resume after the restart). Quitting the
 * app installs a downloaded update too; that quit is the user's own.
 *
 * `agents` counts the runs in progress: task agents and the Delegate's turns.
 */
export function createUpdateService(emit: (status: UpdateStatus) => void, agents: () => number) {
  const prefsFile = new JsonFile<UpdatePreferences>(userDataPath('updates.json'))
  let preferences = DEFAULT_UPDATE_PREFERENCES
  let state: UpdateState = { kind: 'idle' }
  let timer: NodeJS.Timeout | undefined
  let lastChecked: string | undefined
  let waiter: NodeJS.Timeout | undefined

  const override = process.env.SCOP_UPDATE_URL
  const bundledFeed = app.isPackaged && existsSync(join(process.resourcesPath, 'app-update.yml'))
  const configured = Boolean(override) || bundledFeed
  if (!configured) {
    state = { kind: 'unavailable', reason: app.isPackaged ? 'This build was made without an update feed.' : 'Updates are off in development builds.' }
  }

  const status = (): UpdateStatus => ({ version: app.getVersion(), preferences, state })
  const set = (next: UpdateState) => {
    state = next
    emit(status())
  }

  if (configured) {
    autoUpdater.logger = { info: (m) => log.info('[updates]', m), warn: (m) => log.warn('[updates]', m), error: (m) => log.error('[updates]', m), debug: () => undefined }
    // Downloads start from 'update-available' below, so their failures are caught here instead of
    // surfacing as unhandled rejections from electron-updater's own download promise.
    autoUpdater.autoDownload = false
    autoUpdater.autoInstallOnAppQuit = true
    if (override) {
      if (!app.isPackaged) {
        // A development build has no app-update.yml; the downloader still reads one for its cache folder.
        const devConfig = userDataPath('dev-app-update.yml')
        mkdirSync(userDataPath(), { recursive: true })
        writeFileSync(devConfig, `provider: generic\nurl: ${JSON.stringify(override)}\nupdaterCacheDirName: ${JSON.stringify(`${app.getName().toLowerCase()}-dev-updater`)}\n`)
        autoUpdater.updateConfigPath = devConfig
        autoUpdater.forceDevUpdateConfig = true
      }
      autoUpdater.setFeedURL({ provider: 'generic', url: override })
    }

    autoUpdater.on('checking-for-update', () => set({ kind: 'checking' }))
    autoUpdater.on('update-not-available', () => set({ kind: 'idle', checkedAt: (lastChecked = new Date().toISOString()) }))
    autoUpdater.on('update-available', (info) => {
      set({ kind: 'available', version: info.version, notes: notesOf(info) })
      autoUpdater.downloadUpdate().catch(() => undefined) // reported through the 'error' event
    })
    autoUpdater.on('download-progress', (progress) => {
      const version = state.kind === 'available' || state.kind === 'downloading' ? state.version : ''
      set({ kind: 'downloading', version, percent: Math.round(progress.percent) })
    })
    autoUpdater.on('update-downloaded', (info) => {
      // Already waiting to restart into it (a second download event): keep waiting.
      if (state.kind !== 'waiting') set({ kind: 'ready', version: info.version, notes: notesOf(info) })
      // scripts/update-e2e.mjs runs unattended: it chooses Restart to update itself, on the same path as the button.
      if (process.env.SCOP_UPDATE_E2E_RESTART === '1' && state.kind === 'ready') {
        log.info('[updates] e2e: choosing Restart to update')
        restartWhenIdle(false)
      }
    })
    autoUpdater.on('error', (error) => {
      log.error('[updates]', error)
      // A failed background check shouldn't hide an update that's already downloaded.
      if (state.kind !== 'ready' && state.kind !== 'waiting') set({ kind: 'error', message: friendlyError(error), checkedAt: lastChecked })
    })
  }

  function applyChannel(): void {
    autoUpdater.channel = preferences.channel === 'beta' ? 'beta' : 'latest'
    autoUpdater.allowPrerelease = preferences.channel === 'beta'
    // Leaving the beta for stable waits for stable to catch up rather than installing an older version.
    autoUpdater.allowDowngrade = false
  }

  async function check(): Promise<UpdateStatus> {
    if (!configured || state.kind === 'checking' || state.kind === 'downloading' || state.kind === 'ready' || state.kind === 'waiting') return status()
    try {
      await autoUpdater.checkForUpdates()
    } catch {
      // Reported through the 'error' event.
    }
    return status()
  }

  function stopWaiting(): void {
    clearInterval(waiter)
    waiter = undefined
  }

  function restart(): void {
    stopWaiting()
    if (state.kind !== 'ready' && state.kind !== 'waiting') return
    log.info('[updates] restarting into', state.version)
    // Quitting runs the before-quit handler, which lets any agent still running save its session first.
    autoUpdater.quitAndInstall(false, true)
  }

  /** Restarts now if nothing is running (or `now`), otherwise waits for the running agents and restarts after the last. */
  function restartWhenIdle(now: boolean): UpdateStatus {
    const step = restartStep(state, agents(), now)
    if (!step) throw new Error('No update is ready to install.')
    if (step === 'restart') {
      restart()
      return status()
    }
    if (state.kind === 'ready') set({ kind: 'waiting', version: state.version, notes: state.notes, agents: agents() })
    if (!waiter) {
      waiter = setInterval(() => {
        if (state.kind !== 'waiting') return stopWaiting()
        const running = agents()
        if (restartStep(state, running) === 'restart') return restart()
        if (running !== state.agents) set({ ...state, agents: running })
      }, WAIT_EVERY)
    }
    return status()
  }

  function schedule(): void {
    clearInterval(timer)
    timer = undefined
    if (!configured || !preferences.automatic) return
    timer = setInterval(() => void check(), CHECK_EVERY)
  }

  return {
    async start(): Promise<void> {
      preferences = { ...DEFAULT_UPDATE_PREFERENCES, ...(await prefsFile.read().catch(() => null)) }
      if (!configured) return
      applyChannel()
      schedule()
      if (preferences.automatic) setTimeout(() => void check(), FIRST_CHECK_DELAY)
      powerMonitor.on('resume', () => {
        if (preferences.automatic) void check()
      })
    },

    check,

    shutdown(): void {
      clearInterval(timer)
      stopWaiting()
    },

    handlers: {
      updateStatus: async () => status(),
      checkForUpdates: check,
      /** Restart to update: waits for running agents first, unless `now`. */
      async installUpdate(now?: boolean): Promise<UpdateStatus> {
        return restartWhenIdle(now === true)
      },
      /** Stops waiting to restart; the update stays downloaded and installs on the next quit. */
      async cancelUpdateRestart(): Promise<UpdateStatus> {
        stopWaiting()
        if (state.kind === 'waiting') set({ kind: 'ready', version: state.version, notes: state.notes })
        return status()
      },
      async setUpdatePreferences(next: UpdatePreferences) {
        const channelChanged = next.channel !== preferences.channel
        preferences = { automatic: next.automatic, channel: next.channel === 'beta' ? 'beta' : 'stable' }
        await prefsFile.write(preferences)
        if (configured) {
          applyChannel()
          schedule()
          if (channelChanged && state.kind !== 'ready') void check()
        }
        emit(status())
        return status()
      },
    },
  }
}

function notesOf(info: UpdateInfo): string | undefined {
  const notes = info.releaseNotes
  const text = Array.isArray(notes) ? notes.map((n) => n.note ?? '').join('\n\n') : notes ?? ''
  const plain = text.replace(/<[^>]+>/g, '').trim()
  return plain || undefined
}

function friendlyError(error: Error): string {
  const message = error.message ?? String(error)
  if (/code signature|not signed|SQRLCodeSignature/i.test(message)) return 'Updates need a signed copy of the app. Download the latest version from the website.'
  if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|net::ERR_/i.test(message)) return 'Couldn’t reach the update server. Check your connection.'
  if (/404|Cannot find channel|latest-mac\.yml|beta-mac\.yml/i.test(message)) return 'The update server has no release for this channel yet.'
  if (/sha512 checksum mismatch/i.test(message)) return 'The downloaded update didn’t match its checksum, so it wasn’t installed.'
  return 'Couldn’t check for updates.'
}

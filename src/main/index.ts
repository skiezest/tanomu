// Must stay the first import: it picks the data folder every other module reads.
import { movedFromScop } from './data-dir'
import { app, autoUpdater as nativeUpdater, BrowserWindow, dialog, shell } from 'electron'
import { createAgentService } from './agent'
import { configureClaudeRuntime } from './agent/claude-runtime'
import { createDelegateService } from './delegate'
import { createEvalService } from './evals'
import { filesHandlers } from './files'
import { registerAttachmentScheme, serveAttachments } from './files/protocol'
import { gitHandlers } from './git'
import { sessionsHandlers } from './sessions'
import { createReviewService } from './git/review-watch'
import { createPullRequestService } from './git/pull-requests'
import { broadcast, handleArea } from './ipc'
import { AGENT_EVENT_CHANNEL, DELEGATE_EVENT_CHANNEL, DISK_LOW_CHANNEL, EVAL_EVENT_CHANNEL, FIX_PROGRESS_CHANNEL, INSTALL_EVENT_CHANNEL, LIMITS_EVENT_CHANNEL, PR_EVENT_CHANNEL, REVIEW_EVENT_CHANNEL, UPDATE_EVENT_CHANNEL, VOICE_EVENT_CHANNEL } from './ipc-contract'
import { mapsHandlers } from './maps'
import { createProcessService } from './process'
import { linksHandlers } from './links'
import { clearRunConfigs, createConnectorsHandlers } from './connectors'
import { createNativeService } from './native'
import { keepAwakeWhile } from './native/keep-awake'
import { simulatorHandlers } from './simulator'
import { stage } from './stage/service'
import { createVoiceService } from './voice'
import { appearanceHandlers, gestureHandlers, letWindowsClose, showMainWindow } from './window'
import { openDemoWindow, resetDemoWindow } from './demo-window'
import { createWorkspaceStore } from './workspace'
import { limitAccounts, whenAccountsChange } from '@shared/accounts'
import { userDataPath } from './paths'
import { installCrashHandling } from './shipping/crashes'
import { createLicenceService } from './shipping/licence'
import { log, logsFolder } from './shipping/log'
import { createUpdateService } from './shipping/updates'
import { createInstallService } from './shipping/install'
import { createLimitsService } from './limits/service'
import { cliReaders } from './limits/readers'
import { createFixesService } from './fixes'
import { createDiskService } from './disk'

/*
 * Scop's main process implements ScopBridge (src/shared/bridge.ts) over IPC.
 * A network server for remote clients (other Macs, the phone) will expose the
 * same handlers later; nothing here assumes the caller is the local window.
 */

installCrashHandling()

// One copy per user data folder: two would write the same workspace files over each other.
// Development builds skip this so they can run beside the installed app.
if (app.isPackaged && !app.requestSingleInstanceLock()) app.exit(0)
app.on('second-instance', () => void showMainWindow())

registerAttachmentScheme()
configureClaudeRuntime(userDataPath('runtimes', 'claude'))

const workspace = createWorkspaceStore()
const limits = createLimitsService(
  cliReaders(() => workspace.settings()),
  (snapshot) => broadcast(LIMITS_EVENT_CHANNEL, snapshot),
  Date.now,
  () => limitAccounts(workspace.settings()),
)
// Claude's plan limits are kept per account: picking another account for new work shows its numbers at once.
workspace.onSave(whenAccountsChange(workspace.settings, () => limits.accountsChanged()))
const agent = createAgentService(
  workspace,
  (event) => {
    broadcast(AGENT_EVENT_CHANNEL, event)
    // An agent that failed on a full disk: offer the clean-up now rather than at the next check.
    if (event.type === 'entry' && event.entry.kind === 'event' && event.entry.fix?.kind === 'clean-up') void disk.checkNow()
  },
  limits,
  // A task's agent messages its project's Delegate; `delegate` exists by the time a run calls this.
  { askDelegate: (projectId, message) => delegate.askFromTask(projectId, message) },
)
const disk = createDiskService({ workspace: () => workspace.snapshot(), running: () => agent.running, emit: (report) => broadcast(DISK_LOW_CHANNEL, report) })
const delegate = createDelegateService(workspace, (event) => broadcast(DELEGATE_EVENT_CHANNEL, event), limits.observeClaudeLine)
// Evals run on the active account like the Delegate; they are never resumed, so quitting stops them (shared/evals.ts).
const evals = createEvalService(workspace, (event) => broadcast(EVAL_EVENT_CHANNEL, event))
const voice = createVoiceService((event) => broadcast(VOICE_EVENT_CHANNEL, event))
const processColumns = createProcessService(() => workspace.settings())
const review = createReviewService((event) => broadcast(REVIEW_EVENT_CHANNEL, event))
const pullRequests = createPullRequestService((event) => broadcast(PR_EVENT_CHANNEL, event))
// Restart to update waits for these: task agents mid-run, and a Delegate turn in progress.
const updates = createUpdateService(
  (status) => broadcast(UPDATE_EVENT_CHANNEL, status),
  () => agent.running.length + (delegate.busy ? 1 : 0) + (evals.busy ? 1 : 0),
)
const install = createInstallService((status) => broadcast(INSTALL_EVENT_CHANNEL, status))
const fixes = createFixesService(() => workspace.settings(), (progress) => broadcast(FIX_PROGRESS_CHANNEL, progress))
const licence = createLicenceService()
const native = createNativeService({ checkForUpdates: updates.check, installUpdate: (now) => updates.handlers.installUpdate(now), openDemo: openDemoWindow, resetDemo: resetDemoWindow })
const stopKeepingAwake = keepAwakeWhile(() => agent.busy || delegate.busy || evals.busy)

// No window ever embeds a <webview>: refuse one outright, whatever asked for it.
app.on('web-contents-created', (_event, contents) => {
  contents.on('will-attach-webview', (event) => event.preventDefault())
})

app.whenReady().then(async () => {
  serveAttachments()
  handleArea('workspace', workspace.handlers)
  handleArea('maps', { ...mapsHandlers, processColumns: processColumns.suggest })
  handleArea('agent', agent.handlers)
  handleArea('delegate', delegate.handlers)
  handleArea('evals', evals.handlers)
  handleArea('git', gitHandlers)
  handleArea('sessions', sessionsHandlers)
  handleArea('review', review.handlers)
  handleArea('pr', pullRequests.handlers)
  handleArea('simulator', simulatorHandlers)
  handleArea('files', filesHandlers)
  handleArea('links', linksHandlers)
  handleArea('connectors', createConnectorsHandlers(() => workspace.settings().claudePath))
  void clearRunConfigs()
  handleArea('appearance', appearanceHandlers)
  handleArea('gestures', gestureHandlers)
  handleArea('demo', { open: openDemoWindow })
  handleArea('voice', voice.handlers)
  handleArea('stage', stage.handlers)
  handleArea('limits', limits.handlers)
  handleArea('release', {
    info: async () => ({ name: app.getName(), version: app.getVersion(), packaged: app.isPackaged }),
    ...updates.handlers,
    ...licence.handlers,
    ...install.handlers,
    revealLogs: async () => void shell.openPath(logsFolder()),
  })
  handleArea('native', native.handlers)
  handleArea('fixes', fixes.handlers)
  handleArea('disk', disk.handlers)
  native.install()
  await showMainWindow()
  log.info(`[main] ${app.getName()} ${app.getVersion()} started`)
  if (movedFromScop) announceRename(movedFromScop)
  void updates.start()
  limits.start()
  disk.start()

  // Clicking the Dock icon with no window on screen brings the main one back (closing it only puts it away).
  app.on('activate', (_event, hasVisibleWindows) => {
    if (!hasVisibleWindows) void showMainWindow()
  })
})

/**
 * The first launch after Scop became Tanomu (data-dir.ts moved the data folder): say what happened, once,
 * and why macOS is about to ask for permissions it had already given Scop. Grants follow the bundle id, which changed.
 */
function announceRename(moved: NonNullable<typeof movedFromScop>): void {
  log.info(`[main] moved the data folder from Scop: ${JSON.stringify(moved)}`)
  const window = BrowserWindow.getAllWindows().find((w) => w.isVisible())
  const options = {
    type: 'info' as const,
    message: 'Scop is now Tanomu',
    detail:
      'Your board, tasks, maps and agents came with it, and agents that were mid-run carry on where they were.\n\n' +
      'macOS keeps permissions per app, so it will ask Tanomu once more: for the microphone the next time you dictate, ' +
      'and for Accessibility and Screen Recording the next time an agent works in a Mac window. Allow them once and that’s it.\n\n' +
      'If macOS asked whether Tanomu may use “Scop Safe Storage” from your keychain, that’s where your sign-ins are kept: Always Allow keeps them.',
    buttons: ['OK'],
  }
  void (window ? dialog.showMessageBox(window, options) : dialog.showMessageBox(options))
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

// Restarting into an update closes the windows before 'before-quit' is sent.
nativeUpdater.on('before-quit-for-update', letWindowsClose)

// Let running agents stop cleanly (Claude Code saves its session on SIGINT) before quitting.
app.on('before-quit', (event) => {
  letWindowsClose()
  stopKeepingAwake()
  voice.shutdown()
  stage.shutdown()
  review.shutdown()
  pullRequests.shutdown()
  updates.shutdown()
  install.shutdown()
  limits.shutdown()
  disk.shutdown()
  void evals.shutdown()
  if (!agent.busy && !delegate.busy) return
  event.preventDefault()
  void Promise.all([agent.shutdown(), delegate.shutdown()]).finally(() => app.quit())
})

import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { AgentEvent, DelegateEvent, ScopBridge, StageEvent, VoiceEvent } from '@shared/bridge'
import type { ReviewEvent } from '@shared/review'
import type { PrEvent } from '@shared/pull-requests'
import type { NativeCommand } from '@shared/native'
import type { PanelCall, PanelPatch } from '@shared/panel'
import type { InstallStatus, UpdateStatus } from '@shared/release'
import type { UsageLimits } from '@shared/limits'
import type { SpaceReport } from '@shared/cleanup'
import type { EvalEvent } from '@shared/evals'
import { smallTrafficLights } from '@shared/traffic-lights'
import { AGENT_EVENT_CHANNEL, DELEGATE_EVENT_CHANNEL, DISK_LOW_CHANNEL, EVAL_EVENT_CHANNEL, FIX_PROGRESS_CHANNEL, FULL_SCREEN_CHANNEL, INSTALL_EVENT_CHANNEL, LIMITS_EVENT_CHANNEL, NATIVE_COMMAND_CHANNEL, OPEN_FOLDER_CHANNEL, PANEL_CALL_CHANNEL, PANEL_PATCH_CHANNEL, PANEL_SHOW_CHANNEL, PANEL_WATCH_CHANNEL, PR_EVENT_CHANNEL, REVIEW_EVENT_CHANNEL, STAGE_EVENT_CHANNEL, SWIPE_CHANNEL, UPDATE_EVENT_CHANNEL, VOICE_EVENT_CHANNEL, channel, type AreaHandlers, type AreaMethod, type InvokableArea } from '../main/ipc-contract'

/** Electron prefixes errors from main with "Error invoking remote method '…': Error: "; the UI wants just the reason. */
const REMOTE_ERROR_PREFIX = /^Error invoking remote method '[^']+': (?:\w*Error: )?/

/** Returns a factory of IPC-backed methods for one bridge area. */
function area<A extends InvokableArea>(name: A) {
  return <M extends AreaMethod<A>>(method: M): AreaHandlers<A>[M] =>
    ((...args: unknown[]) =>
      ipcRenderer.invoke(channel(name, method), ...args).catch((error: Error) => {
        throw new Error(error.message.replace(REMOTE_ERROR_PREFIX, ''))
      })) as AreaHandlers<A>[M]
}

/**
 * A push channel whose messages wait for their first listener. A folder dropped on the Dock
 * icon can launch the app, and a menu item can reopen its window: both arrive before the app
 * has mounted, and must not be lost.
 */
function waitingForListener<T>(channelName: string) {
  const waiting: T[] = []
  const listeners = new Set<(value: T) => void>()
  ipcRenderer.on(channelName, (_event, value: T) => {
    if (listeners.size === 0) return void waiting.push(value)
    for (const listener of listeners) listener(value)
  })
  return (listener: (value: T) => void) => {
    listeners.add(listener)
    for (const value of waiting.splice(0)) listener(value)
    return () => void listeners.delete(listener)
  }
}

const onOpenFolder = waitingForListener<string>(OPEN_FOLDER_CHANNEL)
const onNativeCommand = waitingForListener<NativeCommand>(NATIVE_COMMAND_CHANNEL)
// The menu bar panel can start the main window just to ask something of it: the ask must wait for the app to mount.
const onPanelCall = waitingForListener<PanelCall>(PANEL_CALL_CHANNEL)

/** A plain push channel: messages go to whoever listens now. */
function pushed<T>(channelName: string) {
  return (listener: (value: T) => void) => {
    const forward = (_event: Electron.IpcRendererEvent, value: T) => listener(value)
    ipcRenderer.on(channelName, forward)
    return () => void ipcRenderer.removeListener(channelName, forward)
  }
}

/** The window tells us when it enters or leaves full screen; a late listener still gets the current answer. */
let fullScreen = false
const fullScreenListeners = new Set<(fullScreen: boolean) => void>()
ipcRenderer.on(FULL_SCREEN_CHANNEL, (_event, value: boolean) => {
  fullScreen = value
  for (const listener of fullScreenListeners) listener(value)
})

const workspace = area('workspace')
const maps = area('maps')
const agent = area('agent')
const delegate = area('delegate')
const evals = area('evals')
const git = area('git')
const sessions = area('sessions')
const simulator = area('simulator')
const files = area('files')
const voice = area('voice')
const stage = area('stage')
const review = area('review')
const links = area('links')
const connectors = area('connectors')
const fixes = area('fixes')
const appearance = area('appearance')
const gestures = area('gestures')
const demo = area('demo')
const limits = area('limits')
const disk = area('disk')
const pr = area('pr')
const release = area('release')
const native = area('native')
const panel = area('panel')

const bridge: ScopBridge = {
  platform: 'electron',
  workspace: { load: workspace('load'), save: workspace('save') },
  maps: {
    list: maps('list'),
    write: maps('write'),
    remove: maps('remove'),
    rename: maps('rename'),
    scanSkills: maps('scanSkills'),
    processColumns: maps('processColumns'),
    defaultVault: maps('defaultVault'),
  },
  agent: {
    start: agent('start'),
    send: agent('send'),
    stop: agent('stop'),
    codexCatalog: agent('codexCatalog'),
    check: agent('check'),
    answerPermission: agent('answerPermission'),
    permissionRules: agent('permissionRules'),
    removePermissionRule: agent('removePermissionRule'),
    installClaude: agent('installClaude'),
    signInClaude: agent('signInClaude'),
    accountStatus: agent('accountStatus'),
    signInAccount: agent('signInAccount'),
    removeAccount: agent('removeAccount'),
    localModels: agent('localModels'),
    startLocalRuntime: agent('startLocalRuntime'),
    pullLocalModel: agent('pullLocalModel'),
    interrupted: agent('interrupted'),
    onEvent(listener) {
      const forward = (_event: Electron.IpcRendererEvent, event: AgentEvent) => listener(event)
      ipcRenderer.on(AGENT_EVENT_CHANNEL, forward)
      return () => void ipcRenderer.removeListener(AGENT_EVENT_CHANNEL, forward)
    },
  },
  delegate: {
    send: delegate('send'),
    respond: delegate('respond'),
    stop: delegate('stop'),
    reset: delegate('reset'),
    notify: delegate('notify'),
    onEvent(listener) {
      const forward = (_event: Electron.IpcRendererEvent, event: DelegateEvent) => listener(event)
      ipcRenderer.on(DELEGATE_EVENT_CHANNEL, forward)
      return () => void ipcRenderer.removeListener(DELEGATE_EVENT_CHANNEL, forward)
    },
  },
  evals: {
    run: evals('run'),
    stop: evals('stop'),
    running: evals('running'),
    onEvent: pushed<EvalEvent>(EVAL_EVENT_CHANNEL),
  },
  sessions: { list: sessions('list'), setup: sessions('setup') },
  git: {
    isRepo: git('isRepo'),
    branches: git('branches'),
    worktreeAdd: git('worktreeAdd'),
    worktreeRemove: git('worktreeRemove'),
    worktreeSetup: git('worktreeSetup'),
    worktreeList: git('worktreeList'),
    mergeBranch: git('mergeBranch'),
  },
  review: {
    changes: review('changes'),
    fileDiff: review('fileDiff'),
    watch: review('watch'),
    unwatch: review('unwatch'),
    onEvent(listener) {
      const forward = (_event: Electron.IpcRendererEvent, event: ReviewEvent) => listener(event)
      ipcRenderer.on(REVIEW_EVENT_CHANNEL, forward)
      return () => void ipcRenderer.removeListener(REVIEW_EVENT_CHANNEL, forward)
    },
  },
  pr: {
    watch: pr('watch'),
    markReady: pr('markReady'),
    merge: pr('merge'),
    onEvent(listener) {
      const forward = (_event: Electron.IpcRendererEvent, event: PrEvent) => listener(event)
      ipcRenderer.on(PR_EVENT_CHANNEL, forward)
      return () => void ipcRenderer.removeListener(PR_EVENT_CHANNEL, forward)
    },
  },
  simulator: { devices: simulator('devices'), boot: simulator('boot'), screenshot: simulator('screenshot') },
  stage: {
    watch: stage('watch'),
    unwatch: stage('unwatch'),
    takeOver: stage('takeOver'),
    handBack: stage('handBack'),
    input: stage('input'),
    navigate: stage('navigate'),
    snapshot: stage('snapshot'),
    macAccess: stage('macAccess'),
    onEvent(listener) {
      const forward = (_event: Electron.IpcRendererEvent, event: StageEvent) => listener(event)
      ipcRenderer.on(STAGE_EVENT_CHANNEL, forward)
      return () => void ipcRenderer.removeListener(STAGE_EVENT_CHANNEL, forward)
    },
  },
  release: {
    info: release('info'),
    updateStatus: release('updateStatus'),
    checkForUpdates: release('checkForUpdates'),
    installUpdate: release('installUpdate'),
    cancelUpdateRestart: release('cancelUpdateRestart'),
    setUpdatePreferences: release('setUpdatePreferences'),
    onUpdate(listener) {
      const forward = (_event: Electron.IpcRendererEvent, status: UpdateStatus) => listener(status)
      ipcRenderer.on(UPDATE_EVENT_CHANNEL, forward)
      return () => void ipcRenderer.removeListener(UPDATE_EVENT_CHANNEL, forward)
    },
    licence: release('licence'),
    activateLicence: release('activateLicence'),
    removeLicence: release('removeLicence'),
    revealLogs: release('revealLogs'),
    installStatus: release('installStatus'),
    installBuild: release('installBuild'),
    cancelInstall: release('cancelInstall'),
    hurryInstall: release('hurryInstall'),
    showInstallLog: release('showInstallLog'),
    onInstall(listener) {
      const forward = (_event: Electron.IpcRendererEvent, status: InstallStatus) => listener(status)
      ipcRenderer.on(INSTALL_EVENT_CHANNEL, forward)
      return () => void ipcRenderer.removeListener(INSTALL_EVENT_CHANNEL, forward)
    },
  },
  limits: {
    read: limits('read'),
    refresh: limits('refresh'),
    onChange: pushed<UsageLimits>(LIMITS_EVENT_CHANNEL),
  },
  disk: {
    space: disk('space'),
    scan: disk('scan'),
    clean: disk('clean'),
    onLow: pushed<SpaceReport>(DISK_LOW_CHANNEL),
  },
  demo: { open: demo('open') },
  appearance: {
    glass: process.platform === 'darwin',
    smallTrafficLights: process.platform === 'darwin' && smallTrafficLights(process.getSystemVersion()),
    setTheme: appearance('setTheme'),
  },
  gestures: {
    swipeFromScroll: gestures('swipeFromScroll'),
    onSwipe(listener) {
      const forward = (_event: Electron.IpcRendererEvent, direction: 'back' | 'forward') => listener(direction)
      ipcRenderer.on(SWIPE_CHANNEL, forward)
      return () => void ipcRenderer.removeListener(SWIPE_CHANNEL, forward)
    },
  },
  links: {
    resolve: links('resolve'),
    status: links('status'),
    connect: links('connect'),
    disconnect: links('disconnect'),
  },
  connectors: {
    status: connectors('status'),
    turnOn: connectors('turnOn'),
    signIn: connectors('signIn'),
    cancelSignIn: connectors('cancelSignIn'),
    setProjects: connectors('setProjects'),
    refreshClaudeAi: connectors('refreshClaudeAi'),
    setClaudeAiProjects: connectors('setClaudeAiProjects'),
    add: connectors('add'),
    turnOff: connectors('turnOff'),
    check: connectors('check'),
  },
  fixes: {
    run: fixes('run'),
    onProgress: pushed(FIX_PROGRESS_CHANNEL),
  },
  files: {
    pickFolder: files('pickFolder'),
    pickImage: files('pickImage'),
    attach: files('attach'),
    reveal: files('reveal'),
    saveCopy: files('saveCopy'),
    copyFile: files('copyFile'),
    inspectFolder: files('inspectFolder'),
    pathForFile(file) {
      return webUtils.getPathForFile(file) || undefined
    },
    onOpenFolder,
  },
  native: {
    sync: native('sync'),
    onCommand: onNativeCommand,
    onFullScreen(listener) {
      fullScreenListeners.add(listener)
      listener(fullScreen)
      return () => void fullScreenListeners.delete(listener)
    },
  },
  panel: {
    watching: panel('watching'),
    onWatch: pushed<boolean>(PANEL_WATCH_CHANNEL),
    publish: panel('publish'),
    onCall: onPanelCall,
    settle: panel('settle'),
    ready: panel('ready'),
    onPatch: pushed<PanelPatch>(PANEL_PATCH_CHANNEL),
    call: panel('call'),
    hide: panel('hide'),
    hold: panel('hold'),
    openMain: panel('openMain'),
    onShow: pushed<void>(PANEL_SHOW_CHANNEL),
  },
  voice: {
    start: voice('start'),
    stop: voice('stop'),
    onEvent(listener) {
      const forward = (_event: Electron.IpcRendererEvent, event: VoiceEvent) => listener(event)
      ipcRenderer.on(VOICE_EVENT_CHANNEL, forward)
      return () => void ipcRenderer.removeListener(VOICE_EVENT_CHANNEL, forward)
    },
  },
}

contextBridge.exposeInMainWorld('scop', bridge)

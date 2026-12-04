import { app, BrowserWindow, nativeTheme, screen, shell, systemPreferences, type Rectangle } from 'electron'
import type { NativeCommand } from '@shared/native'
import type { AreaHandlers } from './ipc-contract'
import { FULL_SCREEN_CHANNEL, NATIVE_COMMAND_CHANNEL, SWIPE_CHANNEL } from './ipc-contract'
import { trustBridgeCaller } from './ipc'
import { join } from 'node:path'
import { JsonFile } from './json-file'
import { installContextMenu } from './native/context-menu'
import { userDataPath } from './paths'
import { recoverFromRendererCrashes } from './shipping/crashes'

const DEFAULT_SIZE = { width: 1320, height: 860 }

/** Where the window was, and whether it was full screen, when it last closed. */
type WindowState = Rectangle & { fullScreen?: boolean }

let main: BrowserWindow | undefined
let opening: Promise<BrowserWindow> | undefined
let quitting = false

/** The main window, whether on screen or closed out of sight (see hideInsteadOfClosing). */
export const mainWindow = (): BrowserWindow | undefined => (main && !main.isDestroyed() ? main : undefined)

/** Once the app is quitting (or restarting into an update), closing the window really closes it. */
export function letWindowsClose(): void {
  quitting = true
}

export const isQuitting = () => quitting

/** The main window without bringing it on screen: created out of sight when there is none (the menu bar panel needs it running). */
export async function ensureMainWindow(): Promise<BrowserWindow> {
  return mainWindow() ?? (await (opening ??= createMainWindow(false).finally(() => (opening = undefined))))
}

/**
 * The main window, in front: created when there is none, brought back when it was closed
 * or minimized. Everything that needs the window (the Dock icon, a menu item, a
 * notification, a folder opened from Finder) comes through here, so there is only ever one.
 */
export async function showMainWindow(): Promise<BrowserWindow> {
  const window = mainWindow() ?? (await (opening ??= createMainWindow().finally(() => (opening = undefined))))
  if (window.isMinimized()) window.restore()
  window.show()
  window.focus()
  return window
}

/**
 * The main window: hidden-inset title bar, bounds remembered between launches. On macOS it sits on the
 * native under-window material, and the renderer's translucent surface tokens let that glass show through.
 */
async function createMainWindow(visible = true): Promise<BrowserWindow> {
  const stateFile = new JsonFile<WindowState>(userDataPath('window-state.json'))
  const saved = await stateFile.read().catch(() => null)
  const { fullScreen, ...bounds } = saved ?? {}

  const window = new BrowserWindow({
    ...(saved && isOnScreen(saved) ? bounds : DEFAULT_SIZE),
    minWidth: 960,
    minHeight: 600,
    show: false,
    fullscreen: fullScreen === true,
    title: app.getName(),
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 16, y: 16 },
    ...(process.platform === 'darwin'
      ? { vibrancy: 'under-window' as const, visualEffectState: 'followWindow' as const, backgroundColor: '#00000000' }
      : { backgroundColor: '#090909' }),
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // Closed, the window keeps working out of sight: saving agents' updates, feeding the menu bar panel. Its timers must not be slowed.
      backgroundThrottling: false,
    },
  })
  main = window

  trustBridgeCaller(window.webContents)
  if (visible) window.once('ready-to-show', () => window.show())
  window.on('close', (event) => {
    void stateFile.write({ ...window.getNormalBounds(), fullScreen: window.isFullScreen() })
    hideInsteadOfClosing(window, event)
  })
  window.on('closed', () => {
    if (main === window) main = undefined
  })
  keepLinksInBrowser(window)
  forwardSwipes(window)
  recoverFromRendererCrashes(window.webContents)
  installContextMenu(window.webContents)
  reportFullScreen(window)
  // The title is the project's name, set with the menu bar (native/index.ts), not the page's <title>.
  window.on('page-title-updated', (event) => event.preventDefault())

  const devServerUrl = process.env.ELECTRON_RENDERER_URL
  if (devServerUrl) await window.loadURL(devServerUrl)
  else await window.loadFile(join(import.meta.dirname, '../renderer/index.html'))
  return window
}

/** Sends a menu bar or Dock menu choice to the app, bringing its window back first. */
export async function sendCommand(command: NativeCommand): Promise<void> {
  const window = await showMainWindow()
  window.webContents.send(NATIVE_COMMAND_CHANNEL, command)
}

/**
 * On a Mac, closing the window of an app that is still working (Mail, Messages, Music)
 * puts the window away and leaves the app running. Scop's window is also where agents'
 * updates land and get saved, so it has to stay alive while they work: the red button
 * and ⌘W hide it, and the Dock icon brings it back as it was.
 */
function hideInsteadOfClosing(window: BrowserWindow, event: Electron.Event): void {
  if (quitting || process.platform !== 'darwin') return
  event.preventDefault()
  // A full-screen window owns its Space: hiding it there leaves an empty one behind.
  if (window.isFullScreen()) {
    window.once('leave-full-screen', () => window.hide())
    window.setFullScreen(false)
  } else {
    window.hide()
  }
}

/** Full screen has no traffic lights; the app closes the gap it leaves for them. */
function reportFullScreen(window: BrowserWindow): void {
  const report = () => window.webContents.send(FULL_SCREEN_CHANNEL, window.isFullScreen())
  window.on('enter-full-screen', report)
  window.on('leave-full-screen', report)
  window.webContents.on('did-finish-load', report)
}

export const appearanceHandlers: AreaHandlers<'appearance'> = {
  async setTheme(theme) {
    nativeTheme.themeSource = theme
  },
}

export const gestureHandlers: AreaHandlers<'gestures'> = {
  async swipeFromScroll() {
    if (process.platform !== 'darwin') return false
    // Read as a string so unset ('', which means the default: on) is told apart from off ('0').
    return systemPreferences.getUserDefault('AppleEnableSwipeNavigateWithScrolls', 'string') !== '0'
  },
}

/**
 * A three-finger swipe goes back or forward. Electron's 'left' is the swipe Safari takes
 * as Back (VS Code reads it the same way); up and down mean nothing here.
 */
function forwardSwipes(window: BrowserWindow): void {
  window.on('swipe', (_event, direction) => {
    if (direction === 'left') window.webContents.send(SWIPE_CHANNEL, 'back')
    else if (direction === 'right') window.webContents.send(SWIPE_CHANNEL, 'forward')
  })
}

/** Saved bounds can point at a display that's no longer connected. */
function isOnScreen(bounds: Rectangle): boolean {
  return screen.getAllDisplays().some(({ workArea: area }) =>
    bounds.x < area.x + area.width &&
    bounds.x + bounds.width > area.x &&
    bounds.y < area.y + area.height &&
    bounds.y + bounds.height > area.y,
  )
}

/** Web links open in the user's browser; the app window never navigates away from Scop. */
function keepLinksInBrowser(window: BrowserWindow): void {
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  window.webContents.on('will-navigate', (event, url) => {
    if (url !== window.webContents.getURL()) {
      event.preventDefault()
      if (/^https?:/.test(url)) void shell.openExternal(url)
    }
  })
}

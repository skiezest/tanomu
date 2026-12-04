import { BrowserWindow, ipcMain, screen, shell, type IpcMainInvokeEvent, type Rectangle, type WebContents } from 'electron'
import { join } from 'node:path'
import { PANEL_BRIDGE_CHANNELS, PANEL_SIZE, panelPosition, type PanelCall, type PanelCallResult } from '@shared/panel'
import { trustBridgeCaller } from '../ipc'
import { PANEL_CALL_CHANNEL, PANEL_PATCH_CHANNEL, PANEL_SHOW_CHANNEL, PANEL_WATCH_CHANNEL, channel, type AreaHandlers, type AreaMethod } from '../ipc-contract'
import { ensureMainWindow, isQuitting, mainWindow, showMainWindow } from '../window'
import { installContextMenu } from './context-menu'

/** A click on the menu bar icon takes the keyboard from the panel first, which hides it: that click must not open it again. */
const REOPEN_GUARD_MS = 250

/**
 * The menu bar Delegate: a small panel under Scop's menu bar icon showing only the Delegate,
 * so you can talk to it without bringing the main window up. It floats over whatever you are
 * in (full-screen apps too), goes away when you click elsewhere or press Esc, and is not a
 * window of the Dock, Mission Control or the Window menu.
 *
 * The panel's page is a mirror (shared/panel.ts): the main window stays the one owner of the
 * workspace, and main only passes messages between the two. Each side may call only its own
 * half of the `panel` bridge, and the panel's page almost nothing else (PANEL_BRIDGE_CHANNELS).
 */
export function createDelegatePanel() {
  let panel: BrowserWindow | undefined
  let opening: Promise<BrowserWindow> | undefined
  let watching = false
  let held = false
  let hiddenAt = 0
  let lastCall = 0
  const pending = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>()
  const owners = new WeakSet<WebContents>()

  const alive = () => (panel && !panel.isDestroyed() ? panel : undefined)

  /** The main window, running (out of sight if it has to be started), with the calls it owes failed if its page goes away. */
  const owner = async (): Promise<WebContents> => {
    const { webContents } = await ensureMainWindow()
    if (!owners.has(webContents)) {
      owners.add(webContents)
      const dropCalls = () => {
        for (const call of pending.values()) call.reject(new Error('Tanomu’s window restarted before it could do that.'))
        pending.clear()
      }
      // A reload or a crash loses the calls in flight, and the new page has to be told a panel is watching.
      webContents.on('did-finish-load', () => {
        dropCalls()
        if (watching) webContents.send(PANEL_WATCH_CHANNEL, true)
      })
      webContents.on('render-process-gone', dropCalls)
      webContents.on('destroyed', dropCalls)
    }
    return webContents
  }

  const setWatching = async (next: boolean) => {
    watching = next
    // Nothing to stop when the main window is gone; starting brings it up.
    const contents = next ? await owner() : mainWindow()?.webContents
    contents?.send(PANEL_WATCH_CHANNEL, next)
  }

  const hide = () => {
    const window = alive()
    if (!window?.isVisible()) return
    window.hide()
    hiddenAt = Date.now()
    void setWatching(false)
  }

  const create = async (): Promise<BrowserWindow> => {
    const window = new BrowserWindow({
      ...PANEL_SIZE,
      show: false,
      frame: false,
      // An NSPanel: it takes the keyboard without pulling Scop's other windows forward, and may sit over a full-screen app.
      type: 'panel',
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      hiddenInMissionControl: true,
      alwaysOnTop: true,
      title: 'Tanomu Delegate',
      vibrancy: 'popover',
      visualEffectState: 'active',
      backgroundColor: '#00000000',
      webPreferences: {
        preload: join(import.meta.dirname, '../preload/index.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    })
    panel = window
    window.setAlwaysOnTop(true, 'pop-up-menu')
    // skipTransformProcessType: without it Electron turns Scop into a Dock-less app for a moment, and the Dock icon blinks.
    window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true })
    window.excludedFromShownWindowsMenu = true

    trustBridgeCaller(window.webContents, PANEL_BRIDGE_CHANNELS)
    installContextMenu(window.webContents)
    window.webContents.setWindowOpenHandler(({ url }) => {
      if (/^https?:/.test(url)) void shell.openExternal(url)
      return { action: 'deny' }
    })
    window.webContents.on('will-navigate', (event, url) => {
      if (url === window.webContents.getURL()) return
      event.preventDefault()
      if (/^https?:/.test(url)) void shell.openExternal(url)
    })

    window.on('blur', () => {
      if (!held && !window.webContents.isDevToolsOpened()) hide()
    })
    window.on('focus', () => (held = false))
    // ⌘W puts it away; it is only destroyed with the app.
    window.on('close', (event) => {
      if (isQuitting()) return
      event.preventDefault()
      hide()
    })
    window.on('closed', () => {
      if (panel === window) panel = undefined
      watching = false
    })

    const query = { panel: 'delegate' }
    const devServerUrl = process.env.ELECTRON_RENDERER_URL
    if (devServerUrl) await window.loadURL(`${devServerUrl}?${new URLSearchParams(query)}`)
    else await window.loadFile(join(import.meta.dirname, '../renderer/index.html'), { query })
    return window
  }

  const show = async (icon: Rectangle) => {
    // The owner first: the panel's page asks it for its state as soon as it loads.
    await owner()
    const window = alive() ?? (await (opening ??= create().finally(() => (opening = undefined))))
    const { x, y } = panelPosition(icon, screen.getDisplayMatching(icon).workArea)
    window.setPosition(x, y, false)
    window.show()
    window.focus()
    window.webContents.send(PANEL_SHOW_CHANNEL)
    await setWatching(true)
  }

  /* ───────── The `panel` bridge: each method answers only its own side. ───────── */

  const fromPanel = (event: IpcMainInvokeEvent) => event.sender === alive()?.webContents && event.senderFrame?.parent === null
  const fromOwner = (event: IpcMainInvokeEvent) => event.sender === mainWindow()?.webContents && event.senderFrame?.parent === null

  const handlers: { [M in AreaMethod<'panel'>]: { from: 'owner' | 'panel'; run: AreaHandlers<'panel'>[M] } } = {
    watching: { from: 'owner', run: async () => watching },
    publish: { from: 'owner', run: async (patch) => void (watching && alive()?.webContents.send(PANEL_PATCH_CHANNEL, patch)) },
    settle: {
      from: 'owner',
      run: async (id, result: PanelCallResult) => {
        const call = pending.get(id)
        if (!call) return
        pending.delete(id)
        if (result.ok) call.resolve(result.value)
        else call.reject(new Error(result.error))
      },
    },
    ready: { from: 'panel', run: async () => void (alive()?.isVisible() && (await setWatching(true))) },
    call: {
      from: 'panel',
      run: async (name, args) => {
        const contents = await owner()
        const id = ++lastCall
        return new Promise((resolve, reject) => {
          pending.set(id, { resolve, reject })
          contents.send(PANEL_CALL_CHANNEL, { id, name, args } satisfies PanelCall)
        })
      },
    },
    hide: { from: 'panel', run: async () => hide() },
    hold: { from: 'panel', run: async () => void (held = true) },
    openMain: {
      from: 'panel',
      run: async () => {
        hide()
        await showMainWindow()
      },
    },
  }
  for (const [method, { from, run }] of Object.entries(handlers)) {
    ipcMain.handle(channel('panel', method), (event, ...args: unknown[]) => {
      if (!(from === 'panel' ? fromPanel(event) : fromOwner(event))) throw new Error('Not allowed.')
      return (run as (...args: unknown[]) => Promise<unknown>)(...args)
    })
  }

  return {
    /** The menu bar icon was clicked: opens the panel under it, or puts it away. */
    toggle(icon: Rectangle): void {
      if (alive()?.isVisible()) return hide()
      if (Date.now() - hiddenAt < REOPEN_GUARD_MS) return
      void show(icon)
    },
    hide,
  }
}

export type DelegatePanel = ReturnType<typeof createDelegatePanel>

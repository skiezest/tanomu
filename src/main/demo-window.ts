import { BrowserWindow, session, shell } from 'electron'
import { join } from 'node:path'
import { installContextMenu } from './native/context-menu'

const SIZE = { width: 1440, height: 900 }

let demo: BrowserWindow | undefined

export const isDemoWindow = (window: BrowserWindow) => window === demo

/**
 * The demo workspace, in a window of its own. It gets no preload script, so it has no
 * `window.scop` and runs the renderer's in-page bridge: scripted agents, no Claude Code,
 * no files, no git. It is never trusted for IPC either (see trustBridgeCaller), and its
 * storage is an in-memory partition, so closing the window throws the demo away and the
 * next one starts fresh. The real workspace keeps running in the main window meanwhile.
 */
export async function openDemoWindow(): Promise<void> {
  if (demo && !demo.isDestroyed()) {
    if (demo.isMinimized()) demo.restore()
    return void demo.focus()
  }

  // No "persist:" prefix: the partition lives in memory and dies with the window.
  const partition = session.fromPartition(`scop-demo-${Date.now()}`)
  partition.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))

  const glass = process.platform === 'darwin'
  const window = new BrowserWindow({
    ...SIZE,
    minWidth: 960,
    minHeight: 600,
    show: false,
    title: 'Tanomu Demo',
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 16, y: 16 },
    ...(glass ? { vibrancy: 'under-window' as const, visualEffectState: 'followWindow' as const, backgroundColor: '#00000000' } : { backgroundColor: '#090909' }),
    webPreferences: { session: partition, contextIsolation: true, nodeIntegration: false, sandbox: true },
  })
  demo = window
  window.once('ready-to-show', () => window.show())
  window.on('closed', () => {
    if (demo === window) demo = undefined
  })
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

  // demo=app tells the page it leaves by closing its window; glass that the window is translucent.
  const query = { demo: 'app', ...(glass && { glass: '' }) }
  const devServerUrl = process.env.ELECTRON_RENDERER_URL
  if (devServerUrl) await window.loadURL(`${devServerUrl}?${new URLSearchParams(query)}`)
  else await window.loadFile(join(import.meta.dirname, '../renderer/index.html'), { query })
}

/** Starts the demo over: a new window on a new partition, so nothing from the last one is kept. */
export async function resetDemoWindow(): Promise<void> {
  const old = demo
  demo = undefined
  if (old && !old.isDestroyed()) old.destroy()
  await openDemoWindow()
}

import { BrowserWindow, type NativeImage } from 'electron'
import type { StageEvent, StageSize, StageState } from '@shared/bridge'
import type { ID } from '@shared/types'
import { VIEWPORTS } from './args'
import { BrowserDriver } from './browser-driver'
import type { Cdp } from './cdp'
import { FrameThrottle } from './throttle'

/** Frames sent to the Stage at most this often while someone watches (~20 fps). */
const FRAME_INTERVAL_MS = 50
const PAINT_FPS_WATCHED = 30
const PAINT_FPS_IDLE = 2
const JPEG_QUALITY = 72
/** Frames wider than this are scaled down before they cross IPC. */
const MAX_FRAME_WIDTH = 1600
/** Browsers kept alive at once; the least recently used one closes first. */
const MAX_SESSIONS = 6

interface Session {
  window: BrowserWindow
  driver: BrowserDriver
  viewport: StageSize
  throttle: FrameThrottle<NativeImage>
  lastUsed: number
}

/**
 * One offscreen Chromium page per task: the agent's browser is the Stage.
 * The page renders offscreen (no window ever shows); the agent drives it over
 * CDP (webContents.debugger) and its paints stream to the renderer as JPEG
 * frames, only while the task's Stage is on screen.
 */
export class BrowserStages {
  private readonly sessions = new Map<ID, Session>()
  private readonly watched = new Set<ID>()

  constructor(
    private readonly emit: (event: StageEvent) => void,
    /** Called when a page's URL or title changes, so the Stage's state can be re-sent. */
    private readonly changed: (taskId: ID) => void,
  ) {}

  has(taskId: ID): boolean {
    return this.sessions.has(taskId)
  }

  /** The task's browser, opened on first use. */
  async session(taskId: ID): Promise<Session> {
    const existing = this.sessions.get(taskId)
    if (existing) {
      existing.lastUsed = Date.now()
      return existing
    }
    this.evictIfFull()
    const session = await this.create(taskId)
    this.sessions.set(taskId, session)
    return session
  }

  state(taskId: ID): StageState['browser'] {
    const session = this.sessions.get(taskId)
    if (!session || session.window.isDestroyed()) return undefined
    const { webContents } = session.window
    return { url: webContents.getURL(), title: webContents.getTitle(), viewport: session.viewport }
  }

  async resize(taskId: ID, viewport: StageSize): Promise<void> {
    const session = await this.session(taskId)
    session.viewport = viewport
    session.window.setContentSize(viewport.width, viewport.height)
    await session.driver.setViewport(viewport)
  }

  watch(taskId: ID, on: boolean): void {
    const session = this.sessions.get(taskId)
    if (on) this.watched.add(taskId)
    else {
      this.watched.delete(taskId)
      session?.throttle.cancel()
    }
    if (!session || session.window.isDestroyed()) return
    session.window.webContents.setFrameRate(on ? PAINT_FPS_WATCHED : PAINT_FPS_IDLE)
    // Offscreen pages paint only on change; ask for one so a new watcher sees the page at once.
    if (on) session.window.webContents.invalidate()
  }

  close(taskId: ID): void {
    const session = this.sessions.get(taskId)
    this.sessions.delete(taskId)
    this.watched.delete(taskId)
    session?.throttle.cancel()
    if (session && !session.window.isDestroyed()) session.window.destroy()
  }

  closeAll(): void {
    for (const taskId of [...this.sessions.keys()]) this.close(taskId)
  }

  private async create(taskId: ID): Promise<Session> {
    const viewport = { ...VIEWPORTS.desktop }
    const window = new BrowserWindow({
      show: false,
      width: viewport.width,
      height: viewport.height,
      useContentSize: true,
      webPreferences: {
        offscreen: true,
        // Each task gets its own cookies and storage, so parallel tasks never share a login by accident.
        partition: `stage-${taskId}`,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false,
      },
    })
    const { webContents } = window
    // Pages on the Stage are the open web: no camera, microphone, location, notifications or other device access.
    webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
    webContents.session.setPermissionCheckHandler(() => false)
    webContents.setFrameRate(this.watched.has(taskId) ? PAINT_FPS_WATCHED : PAINT_FPS_IDLE)
    // Popups and target=_blank links open in the same page, which is the one on the Stage.
    webContents.setWindowOpenHandler(({ url }) => {
      void webContents.loadURL(url)
      return { action: 'deny' }
    })
    await webContents.loadURL('about:blank')

    webContents.debugger.attach('1.3')
    const cdp: Cdp = {
      send: (method, params) => webContents.debugger.sendCommand(method, params),
      on: (listener) => webContents.debugger.on('message', (_event, method, params) => listener(method, params)),
    }
    const driver = new BrowserDriver(cdp)
    await driver.init()
    await driver.setViewport(viewport)

    const session: Session = {
      window,
      driver,
      viewport,
      lastUsed: Date.now(),
      throttle: new FrameThrottle<NativeImage>(FRAME_INTERVAL_MS, (image) => this.sendFrame(taskId, session, image)),
    }
    webContents.on('paint', (_event, _dirty, image) => {
      if (this.watched.has(taskId)) session.throttle.push(image)
    })
    const sendState = () => this.changed(taskId)
    webContents.on('did-navigate', sendState)
    webContents.on('did-navigate-in-page', sendState)
    webContents.on('page-title-updated', sendState)
    // DevTools or a crash takes the debugger away; the next tool call starts a fresh browser.
    webContents.debugger.on('detach', () => this.sessions.get(taskId) === session && this.close(taskId))
    webContents.on('render-process-gone', () => this.sessions.get(taskId) === session && this.close(taskId))
    return session
  }

  private sendFrame(taskId: ID, session: Session, image: NativeImage): void {
    if (image.isEmpty()) return
    const scaled = image.getSize().width > MAX_FRAME_WIDTH ? image.resize({ width: MAX_FRAME_WIDTH, quality: 'good' }) : image
    this.emit({ type: 'frame', taskId, surface: 'browser', data: scaled.toJPEG(JPEG_QUALITY).toString('base64'), size: session.viewport })
  }

  private evictIfFull(): void {
    if (this.sessions.size < MAX_SESSIONS) return
    const idle = [...this.sessions.entries()].filter(([id]) => !this.watched.has(id)).sort((a, b) => a[1].lastUsed - b[1].lastUsed)
    const oldest = idle[0]?.[0]
    if (oldest) this.close(oldest)
  }
}

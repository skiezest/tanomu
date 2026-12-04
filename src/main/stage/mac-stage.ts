import { nativeImage, shell } from 'electron'
import type { StageEvent, StageMacAccess, StageMacWindow, StageState } from '@shared/bridge'
import type { ID } from '@shared/types'
import { WindowHelper } from './mac-helper'
import { agentScale, AGENT_IMAGE_EDGE, type MacWindow } from './mac-windows'
import { waitForStill } from './still'
import { nextDelay } from './throttle'

/** About 4 fps while someone watches: a window capture takes 20–60 ms. */
const FRAME_INTERVAL_MS = 250
/** Frames for the Stage: sharp on a Retina pane without flooding IPC. */
const FRAME_EDGE = 1600
const FRAME_QUALITY = 0.7
const MAX_FAILURES = 3
/** Between captures while waiting for a window to settle: a grab takes 20–60 ms, an app or a remote screen reacts slower. */
const SETTLE_GAP_MS = 150

/** Where to send the user for each missing permission. */
const SETTINGS = {
  accessibility: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility',
  screenRecording: 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture',
}

export const NO_MAC_WINDOW = 'No Mac window is open on your Stage yet. List them with scop_mac_windows, then open one with scop_mac_open.'

export interface Capture {
  data: string
  imageWidth: number
  imageHeight: number
  /** The window's size in points. */
  width: number
  height: number
}

interface Attached {
  window: MacWindow
  /** Pixels of the agent's screenshots per window point; its coordinates are divided by it. */
  scale: number
}

interface Loop {
  active: boolean
}

/**
 * Mac windows on the Stage: the one window each task's agent drives, streamed
 * while someone watches, and the input that reaches it, all through the Scop
 * Window Control helper.
 */
export class MacStages {
  readonly helper = new WindowHelper()
  private readonly attached = new Map<ID, Attached>()
  private readonly watching = new Set<ID>()
  private readonly loops = new Map<ID, Loop>()
  private access: StageMacAccess | undefined

  constructor(
    private readonly emit: (event: StageEvent) => void,
    private readonly emitState: (taskId: ID) => void,
  ) {}

  state(taskId: ID): StageState['mac'] {
    const current = this.attached.get(taskId)
    if (!current && !this.access) return undefined
    return { window: current && macWindow(current.window), access: this.access }
  }

  /** What macOS allows the helper; with `request`, asks for what's missing and opens its pane in System Settings. */
  async checkAccess(request = false): Promise<StageMacAccess> {
    const result = await this.helper.call<StageMacAccess>(request ? 'request' : 'status', {}, 60_000)
    this.access = { accessibility: result.accessibility, screenRecording: result.screenRecording }
    if (request) {
      const missing = !this.access.accessibility ? SETTINGS.accessibility : !this.access.screenRecording ? SETTINGS.screenRecording : undefined
      if (missing) void shell.openExternal(missing)
    }
    for (const taskId of this.watching) this.emitState(taskId)
    return this.access
  }

  async windows(): Promise<MacWindow[]> {
    const { windows } = await this.helper.call<{ windows: MacWindow[] }>('windows', {}, 10_000)
    return windows
  }

  async window(id: number): Promise<MacWindow> {
    return this.helper.call<MacWindow>('window', { window: id }, 10_000)
  }

  attach(taskId: ID, window: MacWindow): void {
    this.attached.set(taskId, { window, scale: agentScale(window) })
    this.emitState(taskId)
    if (this.watching.has(taskId)) this.startLoop(taskId)
  }

  current(taskId: ID): Attached {
    const current = this.attached.get(taskId)
    if (!current) throw new Error(NO_MAC_WINDOW)
    return current
  }

  has(taskId: ID): boolean {
    return this.attached.has(taskId)
  }

  watch(taskId: ID): void {
    this.watching.add(taskId)
    void this.checkAccess().catch(() => undefined)
    if (this.attached.has(taskId)) this.startLoop(taskId)
  }

  unwatch(taskId: ID): void {
    this.watching.delete(taskId)
    const loop = this.loops.get(taskId)
    if (loop) loop.active = false
    this.loops.delete(taskId)
  }

  stopAll(): void {
    for (const taskId of [...this.watching]) this.unwatch(taskId)
    this.helper.stop()
  }

  /** A screenshot for the agent, at most AGENT_IMAGE_EDGE and never bigger than the window in points, so its pixels map back simply. */
  async agentShot(taskId: ID): Promise<Capture> {
    const current = this.current(taskId)
    const edge = Math.min(AGENT_IMAGE_EDGE, Math.max(current.window.width, current.window.height))
    const shot = await this.capture(current.window.id, edge, 0.8)
    current.scale = shot.imageWidth / Math.max(1, shot.width)
    this.resized(taskId, current, shot)
    return shot
  }

  /** agentShot once the window stops moving, to answer an action with what it did. */
  settledShot(taskId: ID): Promise<Capture> {
    const thumb = (shot: Capture) => nativeImage.createFromBuffer(Buffer.from(shot.data, 'base64')).resize({ width: 120 }).toBitmap()
    return waitForStill(() => this.agentShot(taskId), thumb, { gapMs: SETTLE_GAP_MS })
  }

  capture(window: number, maxEdge: number, quality: number): Promise<Capture> {
    return this.helper.call<Capture>('capture', { window, maxEdge, quality }, 15_000)
  }

  /** Runs an input command on the task's window. Points are window points. */
  input<T = { mode: string }>(taskId: ID, cmd: string, args: Record<string, unknown> = {}): Promise<T> {
    return this.helper.call<T>(cmd, { window: this.current(taskId).window.id, ...args })
  }

  private startLoop(taskId: ID): void {
    const existing = this.loops.get(taskId)
    if (existing) existing.active = false
    const loop: Loop = { active: true }
    this.loops.set(taskId, loop)
    void this.poll(taskId, loop)
  }

  private async poll(taskId: ID, loop: Loop): Promise<void> {
    let failures = 0
    while (loop.active) {
      const started = Date.now()
      const current = this.attached.get(taskId)
      if (!current) return
      try {
        const frame = await this.capture(current.window.id, FRAME_EDGE, FRAME_QUALITY)
        failures = 0
        if (!loop.active) return
        this.resized(taskId, current, frame)
        this.emit({ type: 'frame', taskId, surface: 'mac', data: frame.data, size: { width: frame.width, height: frame.height } })
      } catch (error) {
        if (++failures >= MAX_FAILURES) {
          loop.active = false
          if (this.loops.get(taskId) === loop) this.loops.delete(taskId)
          this.emit({ type: 'problem', taskId, surface: 'mac', message: (error as Error).message })
          void this.checkAccess().catch(() => undefined)
          return
        }
      }
      await new Promise((resolve) => setTimeout(resolve, nextDelay(started, Date.now(), FRAME_INTERVAL_MS)))
    }
  }

  /** The window was resized: keep its size (and the agent's scale) current. */
  private resized(taskId: ID, current: Attached, shot: { width: number; height: number }): void {
    if (Math.round(shot.width) === Math.round(current.window.width) && Math.round(shot.height) === Math.round(current.window.height)) return
    current.window = { ...current.window, width: shot.width, height: shot.height }
    this.emitState(taskId)
  }
}

function macWindow(window: MacWindow): StageMacWindow {
  return { id: window.id, app: window.app, title: window.title, size: { width: window.width, height: window.height } }
}

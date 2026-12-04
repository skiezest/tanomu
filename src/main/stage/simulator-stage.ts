import { nativeImage, type NativeImage } from 'electron'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { StageEvent, StageSize } from '@shared/bridge'
import type { ID } from '@shared/types'
import { agentEnv } from '../agent/shell-env'
import { run } from '../exec'
import { resolveUdid, simctl } from '../simulator'
import { NO_SIM_INPUT, SIM_INPUT_TOOLS, checkPoint, pointSize, swipeCommand, tapCommand, typeCommand, type SimInputTool } from './sim-input'
import { waitForStill } from './still'
import { nextDelay } from './throttle'

/** simctl screenshots take ~150–300 ms; one every 300 ms gives ~3 fps without hogging the CPU. */
const FRAME_INTERVAL_MS = 300
/** Frames are scaled to this height before they cross IPC. */
const FRAME_HEIGHT = 1000
const JPEG_QUALITY = 75
/** The agent's screenshots: sharp enough to read small text at point size. */
const AGENT_JPEG_QUALITY = 80
/** Width of the thumbnails compared to tell whether the screen still moves. */
const STILL_THUMB = 120
/** Consecutive failed captures before the Stage reports a problem and stops polling. */
const MAX_FAILURES = 3
/** How long "no input tool installed" is remembered before looking again. */
const TOOL_CHECK_TTL_MS = 30_000

interface Loop {
  udid: string
  active: boolean
}

/**
 * The simulator on the Stage: polls `simctl io screenshot` only while someone
 * watches, and taps, swipes and types through AXe or idb when one is installed.
 */
export class SimulatorStages {
  private readonly loops = new Map<ID, Loop>()
  /** Last known screen size in points, by UDID, to check and draw taps. */
  private readonly screens = new Map<string, StageSize>()
  private tool: { value: SimInputTool | null; checkedAt: number } | undefined
  private folder: Promise<string> | undefined

  constructor(private readonly emit: (event: StageEvent) => void) {}

  watch(taskId: ID, udid: string): void {
    const current = this.loops.get(taskId)
    if (current?.active && current.udid === udid) return
    this.unwatch(taskId)
    const loop: Loop = { udid, active: true }
    this.loops.set(taskId, loop)
    void this.poll(taskId, loop)
  }

  unwatch(taskId: ID): void {
    const loop = this.loops.get(taskId)
    if (loop) loop.active = false
    this.loops.delete(taskId)
  }

  stopAll(): void {
    for (const taskId of [...this.loops.keys()]) this.unwatch(taskId)
    void this.folder?.then((folder) => rm(folder, { recursive: true, force: true }))
  }

  /** The installed input tool, or null when taps aren't possible. */
  async inputTool(): Promise<SimInputTool | null> {
    if (this.tool && (this.tool.value || Date.now() - this.tool.checkedAt < TOOL_CHECK_TTL_MS)) return this.tool.value
    const env = await agentEnv()
    let value: SimInputTool | null = null
    for (const tool of SIM_INPUT_TOOLS) {
      if (await run('/usr/bin/which', [tool], { env, timeoutMs: 3000 }).then(Boolean, () => false)) {
        value = tool
        break
      }
    }
    this.tool = { value, checkedAt: Date.now() }
    return value
  }

  screen(udid: string): StageSize | undefined {
    return this.screens.get(udid)
  }

  /** A tap, or a long press when `hold` is LONG_PRESS_S seconds or more. */
  async tap(udid: string, x: number, y: number, hold?: number): Promise<string> {
    const real = await resolveUdid(udid)
    checkPoint(x, y, this.screens.get(real))
    await this.runInput(await this.requireTool().then((tool) => tapCommand(tool, real, x, y, hold)))
    return real
  }

  async swipe(udid: string, swipe: { fromX: number; fromY: number; toX: number; toY: number; duration?: number }): Promise<string> {
    const real = await resolveUdid(udid)
    checkPoint(swipe.fromX, swipe.fromY, this.screens.get(real))
    checkPoint(swipe.toX, swipe.toY, this.screens.get(real))
    await this.runInput(await this.requireTool().then((tool) => swipeCommand(tool, real, swipe)))
    return real
  }

  async type(udid: string, text: string): Promise<string> {
    const real = await resolveUdid(udid)
    await this.runInput(await this.requireTool().then((tool) => typeCommand(tool, real, text)))
    return real
  }

  private async requireTool(): Promise<SimInputTool> {
    const tool = await this.inputTool()
    if (!tool) throw new Error(NO_SIM_INPUT)
    return tool
  }

  private async runInput([command, args]: [string, string[]]): Promise<void> {
    await run(command, args, { env: await agentEnv(), timeoutMs: 15_000 })
  }

  private async poll(taskId: ID, loop: Loop): Promise<void> {
    let failures = 0
    let udid: string
    try {
      udid = await resolveUdid(loop.udid)
    } catch (error) {
      this.problem(taskId, loop, error)
      return
    }
    while (loop.active) {
      const started = Date.now()
      try {
        const frame = await this.capture(udid)
        failures = 0
        if (loop.active) this.emit({ type: 'frame', taskId, surface: 'simulator', ...frame })
      } catch (error) {
        if (++failures >= MAX_FAILURES) {
          this.problem(taskId, loop, error)
          return
        }
      }
      await new Promise((resolve) => setTimeout(resolve, nextDelay(started, Date.now(), FRAME_INTERVAL_MS)))
    }
  }

  private problem(taskId: ID, loop: Loop, error: unknown): void {
    loop.active = false
    if (this.loops.get(taskId) === loop) this.loops.delete(taskId)
    this.emit({ type: 'problem', taskId, surface: 'simulator', message: (error as Error).message })
  }

  private async capture(udid: string): Promise<{ data: string; size: StageSize }> {
    const { image, size } = await this.grab(udid, 'stage')
    const scaled = image.getSize().height > FRAME_HEIGHT ? image.resize({ height: FRAME_HEIGHT, quality: 'good' }) : image
    return { data: scaled.toJPEG(JPEG_QUALITY).toString('base64'), size }
  }

  /**
   * A screenshot for the agent once the screen stops moving, at the screen's
   * size in points: its pixels are the coordinates scop_simulator_tap takes,
   * and it costs the model a ninth of a full-resolution one.
   */
  async agentShot(udid: string): Promise<{ data: string; size: StageSize }> {
    const real = await resolveUdid(udid)
    const take = () => this.grab(real, 'agent')
    const { image, size } = await waitForStill(take, (shot) => shot.image.resize({ width: STILL_THUMB }).toBitmap())
    return { data: image.resize({ width: size.width, height: size.height, quality: 'good' }).toJPEG(AGENT_JPEG_QUALITY).toString('base64'), size }
  }

  /** One `simctl io screenshot`, decoded; `use` keeps the Stage's loop and the agent's shots in separate files. */
  private async grab(udid: string, use: 'stage' | 'agent'): Promise<{ image: NativeImage; size: StageSize }> {
    this.folder ??= mkdtemp(join(tmpdir(), 'scop-stage-'))
    const path = join(await this.folder, `${udid}-${use}.jpg`)
    await simctl('io', udid, 'screenshot', '--type=jpeg', path)
    const image = nativeImage.createFromBuffer(await readFile(path))
    const pixels = image.getSize()
    const size = pointSize(pixels.width, pixels.height)
    this.screens.set(udid, size)
    return { image, size }
  }
}

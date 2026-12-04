import type { Attachment, ID } from '@shared/types'
import type { StageAction, StageController, StageEvent, StageInput, StageState, StageSurface } from '@shared/bridge'
import { nanoid } from 'nanoid'
import { createAttachment } from '../files/attachments'
import { writeFile } from 'node:fs/promises'
import type { AreaHandlers } from '../ipc-contract'
import { captureScreenshot } from '../simulator'
import { normalizeUrl } from './args'
import { BrowserStages } from './browser-stage'
import { keyFromEvent } from './keys'
import { macKeyFromInput } from './mac-keys'
import { MacStages } from './mac-stage'
import { SimulatorStages } from './simulator-stage'

export const TAKEN_OVER = 'The user has taken over the Stage and is driving it themselves. Wait for them to hand it back, or ask them what to do (scop_update_status "input").'

/**
 * The Stage: each task's live surfaces (its browser, its simulator, a Mac window), who is
 * driving them, and the events that draw the agent's clicks on screen. The
 * renderer reaches it through the `stage` bridge area; agent tools through
 * ./tools.ts.
 */
export function createStageService(emit: (event: StageEvent) => void) {
  const controllers = new Map<ID, StageController>()
  /** The simulator each task watches, for snapshots. */
  const watchedSimulator = new Map<ID, string>()
  const browsers = new BrowserStages(emit, (taskId) => emitState(taskId))
  const simulators = new SimulatorStages(emit)
  const macs = new MacStages(emit, (taskId) => emitState(taskId))

  const controller = (taskId: ID) => controllers.get(taskId) ?? 'agent'

  async function state(taskId: ID): Promise<StageState> {
    const udid = watchedSimulator.get(taskId)
    return {
      taskId,
      controller: controller(taskId),
      browser: browsers.state(taskId),
      simulator: udid ? { udid, input: await simulators.inputTool() } : undefined,
      mac: macs.state(taskId),
    }
  }

  function emitState(taskId: ID): void {
    void state(taskId).then((value) => emit({ type: 'state', state: value }))
  }

  function action(taskId: ID, surface: StageSurface, fields: Omit<StageAction, 'id' | 'at' | 'by'>, by: StageController = 'agent'): void {
    emit({ type: 'action', taskId, surface, action: { id: nanoid(8), at: Date.now(), by, ...fields } })
  }

  function setController(taskId: ID, value: StageController): Promise<StageState> {
    if (value === 'agent') controllers.delete(taskId)
    else controllers.set(taskId, value)
    emitState(taskId)
    return state(taskId)
  }

  function requireUser(taskId: ID): void {
    if (controller(taskId) !== 'user') throw new Error('Take over the Stage first.')
  }

  async function userInput(taskId: ID, surface: StageSurface, input: StageInput): Promise<void> {
    requireUser(taskId)
    if (surface === 'mac') return macInput(taskId, input)
    if (surface === 'simulator') {
      const udid = watchedSimulator.get(taskId) ?? 'booted'
      if (input.type === 'click') {
        await simulators.tap(udid, input.x, input.y)
        action(taskId, surface, { kind: 'tap', x: input.x, y: input.y }, 'user')
      } else if (input.type === 'text') await simulators.type(udid, input.text)
      return
    }
    if (!browsers.has(taskId)) return
    const { driver } = await browsers.session(taskId)
    switch (input.type) {
      case 'click':
        await driver.mouseClick(input.x, input.y)
        action(taskId, surface, { kind: 'click', x: input.x, y: input.y }, 'user')
        return
      case 'scroll':
        return driver.wheel(input.x, input.y, input.dx, input.dy)
      case 'key':
        return driver.key(keyFromEvent(input))
      case 'text':
        await driver.insertText(input.text)
        return
    }
  }

  /** The user's input on a Mac window from the Stage: in the background, so Scop keeps the focus they're using. */
  async function macInput(taskId: ID, input: StageInput): Promise<void> {
    if (!macs.has(taskId)) return
    switch (input.type) {
      case 'click':
        await macs.input(taskId, 'click', { x: input.x, y: input.y })
        action(taskId, 'mac', { kind: 'click', x: input.x, y: input.y }, 'user')
        return
      case 'scroll':
        await macs.input(taskId, 'scroll', { x: input.x, y: input.y, dx: Math.round(input.dx), dy: Math.round(input.dy) })
        return
      case 'key': {
        const key = macKeyFromInput(input)
        if (!key) return
        if ('text' in key) await macs.input(taskId, 'type', { text: key.text })
        else await macs.input(taskId, 'key', { keyCode: key.key.keyCode, flags: key.key.flags })
        return
      }
      case 'text':
        await macs.input(taskId, 'type', { text: input.text })
        return
    }
  }

  async function snapshot(taskId: ID, surface: StageSurface, projectId: ID): Promise<Attachment> {
    const name = `${surface}-${new Date().toISOString().replace(/[:.]/g, '-')}.png`
    if (surface === 'mac') {
      const { window } = macs.current(taskId)
      const shot = await macs.capture(window.id, 3000, 0.9)
      return createAttachment(projectId, name.replace(/\.png$/, '.jpg'), 'screenshot', (path) => writeFile(path, Buffer.from(shot.data, 'base64')), 'image/jpeg')
    }
    if (surface === 'simulator') return captureScreenshot(watchedSimulator.get(taskId) ?? 'booted', projectId)
    if (!browsers.has(taskId)) throw new Error('The browser has no page open yet.')
    const data = await (await browsers.session(taskId)).driver.screenshot()
    return createAttachment(projectId, name, 'screenshot', (path) => writeFile(path, Buffer.from(data, 'base64')), 'image/png')
  }

  const handlers: AreaHandlers<'stage'> = {
    async watch(taskId, surface, options) {
      if (surface === 'mac') {
        simulators.unwatch(taskId)
        browsers.watch(taskId, false)
        macs.watch(taskId)
        return state(taskId)
      }
      macs.unwatch(taskId)
      if (surface === 'browser') {
        simulators.unwatch(taskId)
        browsers.watch(taskId, true)
      } else {
        browsers.watch(taskId, false)
        const udid = options?.simulatorUdid || 'booted'
        watchedSimulator.set(taskId, udid)
        simulators.watch(taskId, udid)
      }
      return state(taskId)
    },
    async unwatch(taskId) {
      browsers.watch(taskId, false)
      simulators.unwatch(taskId)
      macs.unwatch(taskId)
    },
    takeOver: (taskId) => setController(taskId, 'user'),
    handBack: (taskId) => setController(taskId, 'agent'),
    input: userInput,
    async navigate(taskId, url) {
      requireUser(taskId)
      const href = normalizeUrl(url)
      await (await browsers.session(taskId)).driver.open(href)
      action(taskId, 'browser', { kind: 'navigate', label: href }, 'user')
      return state(taskId)
    },
    snapshot,
    macAccess: (request) => macs.checkAccess(request),
  }

  return {
    handlers,
    browsers,
    simulators,
    macs,
    action,
    emitState,
    /** Throws the "taken over" message when the user is driving this task's Stage. */
    assertAgentControl(taskId: ID): void {
      if (controller(taskId) === 'user') throw new Error(TAKEN_OVER)
    },
    shutdown(): void {
      browsers.closeAll()
      simulators.stopAll()
      macs.stopAll()
    },
  }
}

export type StageService = ReturnType<typeof createStageService>

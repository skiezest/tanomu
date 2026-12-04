import type { Attachment } from '@shared/types'
import { writeFile } from 'node:fs/promises'
import { attachmentPath, createAttachment } from '../files/attachments'
import type { RunContext } from '../agent/relay'
import { MAC_WINDOW_TOOL, type PermissionCall, type PermissionResult } from '../agent/permissions'
import { PERMISSION_PENDING, type StageToolCall, type ToolReply } from '../agent/scop-tools'
import { normalizeUrl, parseViewport } from './args'
import { runSteps, type StageMark } from './browser-steps'
import { LONG_PRESS_S } from './sim-input'
import { parseMacKey } from './mac-keys'
import { describeWindow, findWindow, listable, offLimits, toWindowPoint } from './mac-windows'
import { stage } from './service'

export const STAGE_TOOLS = new Set<string>([
  'scop_browser_open',
  'scop_browser_click',
  'scop_browser_type',
  'scop_browser_key',
  'scop_browser_scroll',
  'scop_browser_screenshot',
  'scop_browser_read',
  'scop_browser_act',
  'scop_simulator_tap',
  'scop_simulator_swipe',
  'scop_simulator_type',
  'scop_mac_windows',
  'scop_mac_read',
  'scop_mac_screenshot',
  'scop_mac_click',
  'scop_mac_drag',
  'scop_mac_type',
  'scop_mac_key',
  'scop_mac_scroll',
])

export function isStageTool(call: { tool: string }): call is StageToolCall {
  return STAGE_TOOLS.has(call.tool)
}

const NO_PAGE = 'No page is open in your browser yet. Open one with scop_browser_open.'

/** Posts a screenshot to the task thread (provided by the ticket tools). */
type AttachScreenshot = (attachment: Attachment, caption: string | undefined, source: 'browser' | 'simulator' | 'screen') => void

/** Carries out a Stage tool for a run. Every action shows on the task's Stage as it happens. */
export async function handleStageTool(call: StageToolCall, run: RunContext, attach: AttachScreenshot): Promise<string | ToolReply> {
  const { taskId } = run
  stage.assertAgentControl(taskId)

  if (call.tool === 'scop_simulator_tap' || call.tool === 'scop_simulator_swipe' || call.tool === 'scop_simulator_type') {
    return simulatorTool(call, run)
  }
  if (isMacTool(call)) return macTool(call, run, attach)
  // Answered by openMacWindow, behind the user's approval (src/main/agent/index.ts).
  if (call.tool === 'scop_mac_open') throw new Error('scop_mac_open is handled before the Stage tools.')

  if (call.tool === 'scop_browser_open') {
    const url = normalizeUrl(call.args.url)
    const viewport = parseViewport(call.args)
    const session = await stage.browsers.session(taskId)
    if (viewport) await stage.browsers.resize(taskId, viewport)
    stage.action(taskId, 'browser', { kind: 'navigate', label: url })
    const page = await session.driver.open(url)
    stage.emitState(taskId)
    const { width, height } = stage.browsers.state(taskId)?.viewport ?? session.viewport
    return `Opened "${page.title || page.url}" at ${width}x${height}; the user watches it live on the task's Stage. Act by ref or name: every action answers with what changed.\n\n${await session.driver.read()}`
  }

  if (!stage.browsers.has(taskId)) throw new Error(NO_PAGE)
  const { driver } = await stage.browsers.session(taskId)
  const mark = (fields: StageMark) => stage.action(taskId, 'browser', fields)

  switch (call.tool) {
    case 'scop_browser_click':
      return runSteps(driver, [{ action: 'click', ...call.args }], mark)
    case 'scop_browser_type':
      return runSteps(driver, [{ action: 'type', ...call.args }], mark)
    case 'scop_browser_key':
      return runSteps(driver, [{ action: 'key', key: call.args.key }], mark)
    case 'scop_browser_scroll':
      return runSteps(driver, [{ action: 'scroll', ...call.args }], mark)
    case 'scop_browser_act':
      return runSteps(driver, call.args.steps, mark)
    case 'scop_browser_screenshot': {
      stage.action(taskId, 'browser', { kind: 'screenshot' })
      if (call.args.attach === false) {
        // Only to look at: a JPEG is a fraction of the PNG's size and costs the model the same.
        return { text: 'Here is the page.', image: { data: await driver.screenshot('jpeg'), mimeType: 'image/jpeg' } }
      }
      const data = await driver.screenshot()
      const image = { data, mimeType: 'image/png' as const }
      const name = `browser-${new Date().toISOString().replace(/[:.]/g, '-')}.png`
      const attachment = await createAttachment(run.projectId, name, 'screenshot', (path) => writeFile(path, Buffer.from(data, 'base64')), 'image/png')
      attach(attachment, call.args.caption, 'browser')
      return { text: `Attached to the task thread (${attachmentPath(attachment.url)}).`, image }
    }
    case 'scop_browser_read':
      return driver.read()
  }
}

async function simulatorTool(
  call: Extract<StageToolCall, { tool: 'scop_simulator_tap' | 'scop_simulator_swipe' | 'scop_simulator_type' }>,
  run: RunContext,
): Promise<string | ToolReply> {
  const udid = call.args.udid || run.simulatorUdid || 'booted'
  /** The action's answer, with the screen once it settles when the agent asked to see it: one call instead of two. */
  const answer = async (text: string): Promise<string | ToolReply> => {
    if (!call.args.screenshot) return text
    const shot = await stage.simulators.agentShot(udid)
    return { text: `${text}\nThe screen after it, at ${shot.size.width}×${shot.size.height} points (this image's pixels are tap coordinates):`, image: { data: shot.data, mimeType: 'image/jpeg' } }
  }
  switch (call.tool) {
    case 'scop_simulator_tap': {
      const { x, y, duration } = call.args
      await stage.simulators.tap(udid, x, y, duration)
      const long = duration !== undefined && duration >= LONG_PRESS_S
      stage.action(run.taskId, 'simulator', long ? { kind: 'press', x, y, duration: Math.round(duration * 1000) } : { kind: 'tap', x, y })
      return answer(`${long ? 'Long-pressed' : 'Tapped'} (${x}, ${y}).${call.args.screenshot ? '' : ' Pass screenshot true to see the result with the tap.'}`)
    }
    case 'scop_simulator_swipe': {
      const { fromX, fromY, toX, toY } = call.args
      await stage.simulators.swipe(udid, call.args)
      stage.action(run.taskId, 'simulator', { kind: 'swipe', x: fromX, y: fromY, toX, toY, duration: Math.round((call.args.duration ?? 0.3) * 1000) })
      return answer(`Swiped from (${fromX}, ${fromY}) to (${toX}, ${toY}).`)
    }
    case 'scop_simulator_type': {
      await stage.simulators.type(udid, call.args.text)
      stage.action(run.taskId, 'simulator', { kind: 'type', label: call.args.text })
      return answer('Typed into the focused field.')
    }
  }
}

/* ───────── Mac windows ───────── */

type MacToolCall = Exclude<Extract<StageToolCall, { tool: `scop_mac_${string}` }>, { tool: 'scop_mac_open' }>

const isMacTool = (call: StageToolCall): call is MacToolCall => call.tool.startsWith('scop_mac_') && call.tool !== 'scop_mac_open'

/** Asks the user, through the permission broker, whether the agent may drive an app. */
type Ask = (call: PermissionCall, requestId?: string) => Promise<PermissionResult | { pending: string }>

/**
 * scop_mac_open: puts a window on the Stage once the user allows its app (once per
 * project with "Always allow"). Answers PERMISSION_PENDING while they haven't, so
 * the MCP server polls again.
 */
export async function openMacWindow(call: Extract<StageToolCall, { tool: 'scop_mac_open' }>, run: RunContext, ask: Ask): Promise<string | ToolReply> {
  stage.assertAgentControl(run.taskId)
  const { requestId, ...query } = call.args
  const window = findWindow(await stage.macs.windows(), query)
  const blocked = offLimits(window)
  if (blocked) throw new Error(`You can't drive ${window.app}: ${blocked}.`)
  if (run.permissionMode !== 'full') {
    const verdict = await ask({ tool_name: MAC_WINDOW_TOOL, input: { app: window.app, title: window.title } }, requestId)
    if ('pending' in verdict) return `${PERMISSION_PENDING}${verdict.pending}`
    if (verdict.behavior === 'deny') return verdict.message
  }
  stage.macs.attach(run.taskId, window)
  const name = `${window.app}${window.title ? ` “${window.title}”` : ''}`
  const access = await stage.macs.checkAccess()
  if (!access.accessibility || !access.screenRecording) {
    await stage.macs.checkAccess(true)
    return `Opened ${name} on the task's Stage, but macOS doesn't yet let Tanomu Window Control ${missingAccess(access)}. Tanomu asked macOS and opened System Settings. Ask the user (scop_update_status "input") to turn on Tanomu Window Control in System Settings › Privacy & Security › ${!access.accessibility ? 'Accessibility' : 'Screen & System Audio Recording'}${!access.accessibility && !access.screenRecording ? ' and Screen & System Audio Recording' : ''}, then try again.`
  }
  return `Opened ${name} (${Math.round(window.width)}×${Math.round(window.height)} points) on the task's Stage; the user watches it live. Take scop_mac_screenshot to see it: x and y for the other scop_mac tools are that image's pixels.`
}

function missingAccess(access: { accessibility: boolean; screenRecording: boolean }): string {
  if (!access.accessibility && !access.screenRecording) return 'see or drive windows (Screen Recording and Accessibility)'
  return access.accessibility ? 'see windows (Screen Recording)' : 'drive windows (Accessibility)'
}

/** Elements of each task's last scop_mac_read, in window points, to mark a press where it happened. */
const readElements = new Map<string, { x: number; y: number }[]>()

interface MacElement {
  index: number
  role: string
  title: string
  value: string
  enabled: boolean
  x: number
  y: number
  width: number
  height: number
}

let lastAccessPrompt = 0

/** When the helper says a permission is missing, asks macOS again (at most every few minutes) and tells the agent what to ask the user. */
async function explainAccess<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work()
  } catch (error) {
    const message = (error as Error).message
    if (!/needs (Accessibility|Screen Recording)/.test(message)) throw error
    if (Date.now() - lastAccessPrompt > 5 * 60_000) {
      lastAccessPrompt = Date.now()
      await stage.macs.checkAccess(true).catch(() => undefined)
    }
    throw new Error(`${message} Ask the user (scop_update_status "input") to turn on Tanomu Window Control there; Tanomu opened the pane for them.`, { cause: error })
  }
}

async function macTool(call: MacToolCall, run: RunContext, attach: AttachScreenshot): Promise<string | ToolReply> {
  const { taskId } = run
  if (call.tool === 'scop_mac_windows') {
    const windows = listable(await stage.macs.windows())
    if (!windows.length) return 'No windows are open on this Mac.'
    const untitled = windows.every((w) => !w.title) ? '\n\n(Titles show once Tanomu Window Control has Screen Recording.)' : ''
    return `Windows on this Mac, visible first (id · app “title” · size in points):\n${windows.map(describeWindow).join('\n')}${untitled}\n\nOpen one with scop_mac_open.`
  }

  const current = stage.macs.current(taskId)
  const mode = 'foreground' in call.args && call.args.foreground ? 'foreground' : 'background'
  const at = (x: number, y: number) => toWindowPoint({ x, y }, current.scale)
  const how = (result: { mode: string }) =>
    result.mode === 'foreground' ? 'with real input (the window came forward for a moment)' : 'in the background'
  const look = 'screenshot' in call.args && call.args.screenshot === true
  const check = look
    ? 'If the window shows no change, the app ignores background input: try again with foreground true.'
    : 'Check it worked with a screenshot (or pass screenshot true to get one with the action); if nothing changed, the app ignores background input, so try again with foreground true.'
  /** The action's answer, with the window once it settles when the agent asked to see it: one call instead of two. */
  const answer = async (text: string): Promise<string | ToolReply> => {
    if (!look) return text
    const shot = await stage.macs.settledShot(taskId)
    return { text: `${text}\nThe window after it, at ${shot.imageWidth}×${shot.imageHeight} px:`, image: { data: shot.data, mimeType: 'image/jpeg' } }
  }

  return explainAccess(async () => {
    switch (call.tool) {
      case 'scop_mac_screenshot': {
        const shot = await stage.macs.agentShot(taskId)
        stage.action(taskId, 'mac', { kind: 'screenshot' })
        const image = { data: shot.data, mimeType: 'image/jpeg' as const }
        const text = `${current.window.app} at ${shot.imageWidth}×${shot.imageHeight} px (the window is ${Math.round(shot.width)}×${Math.round(shot.height)} points). Use this image's pixels for x and y.`
        if (!call.args.attach) return { text, image }
        const name = `mac-${new Date().toISOString().replace(/[:.]/g, '-')}.jpg`
        const attachment = await createAttachment(run.projectId, name, 'screenshot', (path) => writeFile(path, Buffer.from(shot.data, 'base64')), 'image/jpeg')
        attach(attachment, call.args.caption, 'screen')
        return { text: `${text} Attached to the task thread.`, image }
      }
      case 'scop_mac_read': {
        const { elements } = await stage.macs.input<{ elements: MacElement[] }>(taskId, 'read')
        readElements.set(taskId, elements.map((e) => ({ x: e.x + e.width / 2, y: e.y + e.height / 2 })))
        if (!elements.length) return 'This window lists no elements (a remote screen or a canvas). Click at x and y from a screenshot instead.'
        const s = current.scale
        const lines = elements.map((e) => {
          const label = [e.title && `“${e.title}”`, e.value && `value “${e.value}”`, !e.enabled && 'disabled'].filter(Boolean).join(' ')
          return `[${e.index}] ${e.role.replace(/^AX/, '')}${label ? ` ${label}` : ''} at (${Math.round((e.x + e.width / 2) * s)}, ${Math.round((e.y + e.height / 2) * s)})`
        })
        return `Elements of ${current.window.app}, with centres in screenshot pixels. Click one by number (scop_mac_click element) or fill it (scop_mac_type element):\n${lines.join('\n')}`
      }
      case 'scop_mac_click': {
        const { element, x, y } = call.args
        if (element !== undefined) {
          await stage.macs.input(taskId, 'press', { index: element })
          const centre = readElements.get(taskId)?.[element - 1]
          stage.action(taskId, 'mac', { kind: 'click', ...centre })
          return answer(`Pressed element ${element}.${look ? '' : ' Take a screenshot to see the result.'}`)
        }
        if (x === undefined || y === undefined) throw new Error('Give an element number from scop_mac_read, or x and y from your latest screenshot.')
        const point = at(x, y)
        const result = await stage.macs.input(taskId, 'click', { ...point, button: call.args.button ?? 'left', count: call.args.double ? 2 : 1, mode })
        stage.action(taskId, 'mac', { kind: 'click', ...point })
        return answer(`${call.args.double ? 'Double-clicked' : 'Clicked'} (${x}, ${y}) ${how(result)}. ${check}`)
      }
      case 'scop_mac_drag': {
        const from = at(call.args.x, call.args.y)
        const to = at(call.args.toX, call.args.toY)
        const result = await stage.macs.input(taskId, 'drag', { ...from, toX: to.x, toY: to.y, mode })
        stage.action(taskId, 'mac', { kind: 'drag', ...from, toX: to.x, toY: to.y })
        return answer(`Dragged from (${call.args.x}, ${call.args.y}) to (${call.args.toX}, ${call.args.toY}) ${how(result)}. ${check}`)
      }
      case 'scop_mac_type': {
        const { text, element, paste } = call.args
        if (element !== undefined) {
          await stage.macs.input(taskId, 'setValue', { index: element, text })
          const centre = readElements.get(taskId)?.[element - 1]
          stage.action(taskId, 'mac', { kind: 'type', label: text, ...centre })
          return answer(`Set element ${element} to the text.`)
        }
        if (paste) {
          const result = await stage.macs.input(taskId, 'paste', { text, mode })
          stage.action(taskId, 'mac', { kind: 'paste', label: text })
          return answer(`Pasted the text with ⌘V ${how(result)}. ${check}`)
        }
        const result = await stage.macs.input<{ mode: string; unmapped?: number }>(taskId, 'type', { text, mode })
        stage.action(taskId, 'mac', { kind: 'type', label: text })
        const unmapped = result.unmapped ? ` ${result.unmapped} character(s) have no key on this keyboard layout and went as Unicode, which remote screens drop: use paste true for those.` : ''
        return answer(`Typed the text ${how(result)}.${unmapped} ${check}`)
      }
      case 'scop_mac_key': {
        const key = parseMacKey(call.args.key)
        const result = await stage.macs.input(taskId, 'key', { keyCode: key.keyCode, flags: key.flags, mode })
        stage.action(taskId, 'mac', { kind: 'key', label: key.label })
        return answer(`Pressed ${key.label} ${how(result)}. ${check}`)
      }
      case 'scop_mac_scroll': {
        const { width, height } = current.window
        const point = call.args.x !== undefined && call.args.y !== undefined ? at(call.args.x, call.args.y) : { x: width / 2, y: height / 2 }
        const dx = Math.round((call.args.dx ?? 0) / current.scale)
        const dy = Math.round(call.args.dy !== undefined ? call.args.dy / current.scale : call.args.dx === undefined ? height * 0.6 : 0)
        const result = await stage.macs.input(taskId, 'scroll', { ...point, dx, dy, mode })
        stage.action(taskId, 'mac', { kind: 'scroll', ...point, label: dy < 0 ? 'up' : dy > 0 ? 'down' : dx < 0 ? 'left' : 'right' })
        return answer(`Scrolled ${how(result)}.`)
      }
    }
  })
}

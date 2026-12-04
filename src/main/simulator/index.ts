import type { Attachment } from '@shared/types'
import type { SimulatorDevice } from '@shared/bridge'
import { CommandError, run } from '../exec'
import type { AreaHandlers } from '../ipc-contract'
import { createAttachment } from '../files/attachments'
import { XCODE_URL } from '@shared/fixes'

/** simctl's JSON: devices grouped by runtime identifier. */
interface SimctlDevices {
  devices: Record<string, { udid: string; name: string; state: string; isAvailable?: boolean }[]>
}

/** Read by agents (a tool's error) and in Scop: where to get Xcode, not a command to run. */
const XCRUN_MISSING = `The iOS Simulator needs Xcode, which isn’t on this Mac yet. It’s free in the App Store: ${XCODE_URL}`

/** simctl answers this when booting a device that is already running. */
const ALREADY_BOOTED = /current state: Booted/

export async function simctl(...args: string[]): Promise<string> {
  try {
    return await run('xcrun', ['simctl', ...args])
  } catch (error) {
    if (error instanceof CommandError && error.missing) throw new Error(XCRUN_MISSING)
    throw error
  }
}

/** "com.apple.CoreSimulator.SimRuntime.iOS-18-2" → "iOS 18.2" */
export function runtimeName(identifier: string): string {
  const name = identifier.slice(identifier.lastIndexOf('.') + 1)
  return name.replace(/-(\d+)-(\d+)$/, ' $1.$2').replace(/-(\d+)$/, ' $1')
}

export function parseDevices(json: string): SimulatorDevice[] {
  const { devices } = JSON.parse(json) as SimctlDevices
  return Object.entries(devices).flatMap(([runtime, list]) =>
    list
      .filter((device) => device.isAvailable !== false)
      .map((device) => ({ udid: device.udid, name: device.name, runtime: runtimeName(runtime), state: device.state })),
  )
}

/** The UDID behind "booted" (or any UDID, unchanged): tools like AXe need the real one. */
export async function resolveUdid(udid: string): Promise<string> {
  if (udid !== 'booted') return udid
  const booted = parseDevices(await simctl('list', 'devices', 'booted', '--json')).find((device) => device.state === 'Booted')
  if (!booted) throw new Error('No simulator is running. Boot one (xcrun simctl boot <udid>) or set the task\'s simulator.')
  return booted.udid
}

/** Saves a screenshot of a simulator ("booted" means the booted one) as an attachment in `folder`. */
export function captureScreenshot(udid: string, folder: string): Promise<Attachment> {
  const name = `simulator-${new Date().toISOString().replace(/[:.]/g, '-')}.png`
  return createAttachment(folder, name, 'screenshot', (path) => simctl('io', udid, 'screenshot', path))
}

export const simulatorHandlers: AreaHandlers<'simulator'> = {
  /** Lists devices with an installed runtime; empty where Xcode is missing (Linux, CI). */
  async devices() {
    try {
      return parseDevices(await simctl('list', 'devices', 'available', '--json'))
    } catch (error) {
      if (error instanceof Error && error.message === XCRUN_MISSING) return []
      throw error
    }
  },

  async boot(udid) {
    try {
      await simctl('boot', udid)
    } catch (error) {
      if (!(error instanceof Error && ALREADY_BOOTED.test(error.message))) throw error
    }
  },

  screenshot: (udid) => captureScreenshot(udid, 'simulator'),
}

import type { DelegateToolCall, DelegateToolResult } from '@shared/bridge'
import type { Device } from '@shared/types'
import { newId } from '@/state/ids'
import { useScop } from '@/state/store'
import { recordChange } from '../changes'
import { fail, ok, type ToolContext } from './lookup'
import { findByName, namesOf } from './validate'

type Args = Extract<DelegateToolCall, { tool: 'manage_machine' }>['args']

const setDevices = (devices: Device[]) => useScop.setState({ devices })

/** Machines that run agents. This Mac can be renamed but never removed. */
export function manageMachine(args: Args, ctx: ToolContext): DelegateToolResult {
  const { devices } = useScop.getState()
  const undo = () => setDevices(devices)

  if (args.action === 'add') {
    if (!args.url) return fail('Pass the machine’s address as url (ws:// or https://).')
    if (findByName(devices, args.name)?.name.toLowerCase() === args.name.trim().toLowerCase()) return fail(`There is already a machine called ${args.name}.`)
    setDevices([...devices, { id: newId(), name: args.name.trim(), kind: 'mac', url: args.url, isLocal: false, status: 'pairing' }])
    recordChange(ctx.turnId, `Added machine ${args.name.trim()}`, undo)
    return ok(`Added ${args.name.trim()}; it shows as pairing until it answers.`)
  }

  const device = findByName(devices, args.name)
  if (!device) return fail(`There is no machine "${args.name}". Machines: ${namesOf(devices)}.`)

  if (args.action === 'rename') {
    const name = args.newName?.trim()
    if (!name) return fail('Pass the new name as newName.')
    setDevices(devices.map((d) => (d.id === device.id ? { ...d, name } : d)))
    recordChange(ctx.turnId, `Machine ${device.name} → ${name}`, undo)
    return ok(`Renamed ${device.name} to ${name}.`)
  }

  if (device.isLocal) return fail(`${device.name} is this Mac; it can be renamed but not removed.`)
  setDevices(devices.filter((d) => d.id !== device.id))
  recordChange(ctx.turnId, `Removed machine ${device.name}`, undo)
  return ok(`Removed ${device.name}.`)
}

import type { RefObject } from 'react'
import { Check, Laptop, Smartphone } from '@/ds/icons'
import type { Device } from '@shared/types'
import { Popover, type Placement } from '@/ds'
import { useScop } from '@/state/store'
import { hasSeveralAccounts } from '@shared/accounts'
import { LimitsPanel, setLimitsOpen, useLimits, useTightestLimit } from '@/features/limits'
import './MachineSwitcher.css'

/** The machine agents run on and what that says: its name, its status and the tightest plan, for a menu row. */
export function useMachine() {
  const devices = useScop((s) => s.devices)
  const limit = useTightestLimit()
  const current = devices.find((d) => d.isLocal) ?? devices[0]
  return { current, limit }
}

/**
 * The machine dropdown: the machines and plan usage. The Agents view is on G A, Go › Agents and the palette. The top
 * bar's project dropdown anchors it, and its menu has a row that opens it.
 */
export function MachineMenu({ anchor, placement, refreshShortcut }: { anchor: RefObject<HTMLElement | null>; placement: Placement; refreshShortcut?: string }) {
  const devices = useScop((s) => s.devices)
  const running = useScop((s) => s.tasks.filter((t) => t.agent.state === 'running').length)
  const open = useLimits((s) => s.open)
  const current = devices.find((d) => d.isLocal) ?? devices[0]
  const close = () => setLimitsOpen(false)
  return (
    <>
      <Popover open={open} onClose={close} anchor={anchor} placement={placement} className="machine-popover">
        <div className="machine-menu">
          <div className="machine-menu__label">Runs agents on</div>
          {devices.map((device) => (
            <MachineRow key={device.id} device={device} selected={device === current} running={device.isLocal ? running : 0} onClick={close} />
          ))}
          <LimitsSection refreshShortcut={refreshShortcut} />
        </div>
      </Popover>
    </>
  )
}

function MachineRow({ device, selected, running, onClick }: { device: Device; selected: boolean; running: number; onClick: () => void }) {
  const status = device.status === 'online' ? (running ? `${running} agent${running > 1 ? 's' : ''} running` : 'Online · idle') : 'Offline'
  return (
    <button className="machine-menu__item" onClick={onClick}>
      {device.kind === 'phone' ? <Smartphone /> : <Laptop />}
      <span className="machine-menu__name truncate">{device.name}</span>
      {selected ? <Check /> : <span />}
      <span className="machine-menu__sub">
        {device.isLocal ? 'This computer · ' : ''}
        {status}
      </span>
    </button>
  )
}

/** Plan usage under its own hairline, once main has read it and a provider is set up (or there are accounts to pick). */
function LimitsSection({ refreshShortcut }: { refreshShortcut?: string }) {
  const providers = useLimits((s) => s.loaded && s.limits.providers.some((p) => p.state !== 'absent'))
  // With several Claude accounts it is also where new work's account is picked, even before any can be read.
  const several = useScop((s) => hasSeveralAccounts(s.settings))
  const shown = providers || several
  if (!shown) return null
  return (
    <>
      <div className="machine-menu__separator" role="separator" />
      <LimitsPanel refreshShortcut={refreshShortcut} />
    </>
  )
}

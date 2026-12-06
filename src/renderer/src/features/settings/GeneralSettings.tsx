import { Moon, Sun, MonitorSmartphone, PanelRight, PictureInPicture2 } from '@/ds/icons'
import type { DelegateUpdateMode } from '@shared/delegate-updates'
import { Segmented, Select, type MenuItem } from '@/ds'
import { useScop } from '@/state/store'
import { CommandKeys } from './CommandKeys'
import { Group, Page, Row } from './SettingsView'
import { BOARD_ENABLED, DELEGATE_ENABLED } from '@shared/product'

const delegateUpdateModes: MenuItem<DelegateUpdateMode>[] = [
  { value: 'mine', label: 'Tasks it follows', description: 'The ones it filed, acted on or follows' },
  { value: 'all', label: 'Every task', description: 'Any task that finishes, asks you or fails' },
  { value: 'off', label: 'Off', description: 'It speaks only when you write to it' },
]

/** How Tanomu looks, and where the Delegate sits. Agents and the project have their own pages. */
export function GeneralSettings() {
  const settings = useScop((s) => s.settings)
  const update = useScop((s) => s.updateSettings)

  return (
    <Page title="General">
      <Group title="Appearance">
        <Row label="Theme">
          <Segmented
            id="theme"
            value={settings.theme}
            onChange={(theme) => update({ theme })}
            options={[
              { value: 'light', label: 'Light', icon: <Sun /> },
              { value: 'dark', label: 'Dark', icon: <Moon /> },
              { value: 'system', label: 'System', icon: <MonitorSmartphone /> },
            ]}
          />
        </Row>
      </Group>

      {/* The Delegate has its own switch (shared/product); what it says about tasks only matters with the board. */}
      {(BOARD_ENABLED || DELEGATE_ENABLED) && (
        <Group title="Delegate">
          <Row
            label="Placement"
            hint={
              <>
                A window over the view, or a panel docked on the right.
                <CommandKeys id="delegate.placement" />
              </>
            }
          >
            <Segmented
              id="delegate-placement"
              value={settings.delegatePlacement ?? 'floating'}
              onChange={(delegatePlacement) => update({ delegatePlacement })}
              options={[
                { value: 'floating', label: 'Floating', icon: <PictureInPicture2 /> },
                { value: 'docked', label: 'Docked', icon: <PanelRight /> },
              ]}
            />
          </Row>
          {BOARD_ENABLED && (
            <Row label="Updates" hint="Which tasks it tells you about without being asked. A dot when it’s closed, a notification when Tanomu is in the background.">
              <Select label="Delegate updates" value={settings.delegateUpdates ?? 'mine'} options={delegateUpdateModes} onChange={(delegateUpdates) => update({ delegateUpdates })} />
            </Row>
          )}
        </Group>
      )}
    </Page>
  )
}

import { Laptop, Smartphone } from '@/ds/icons'
import { Badge } from '@/ds'
import { useScop } from '@/state/store'
import { Group, Page, Row } from './SettingsView'

/**
 * Devices are the Macs that run agents. Today that is this Mac; pairing another
 * Mac (a Mac mini as an always-on runner) and checking in from a phone come next,
 * over the same bridge contract the desktop app uses. Until they do, the page
 * lists what's connected and offers no disabled "soon" buttons.
 */
export function DeviceSettings() {
  const devices = useScop((s) => s.devices)
  return (
    <Page title="Machines" lede="Where your agents run.">
      <Group title="Connected">
        {devices.map((device) => (
          <Row
            key={device.id}
            label={
              <>
                {device.kind === 'phone' ? <Smartphone size={15} /> : <Laptop size={15} />}
                {device.name}
              </>
            }
            hint={device.isLocal ? 'This Mac · runs agents locally' : device.url}
          >
            <Badge variant="solid" color={device.status === 'online' ? 'green' : 'gray'}>
              {device.status === 'online' ? 'Online' : 'Offline'}
            </Badge>
          </Row>
        ))}
      </Group>
    </Page>
  )
}

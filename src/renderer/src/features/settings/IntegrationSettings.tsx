import { useEffect, useState } from 'react'
import { SERVICE_NAMES, type LinkService } from '@shared/links'
import { Badge, Button, Input, Spinner } from '@/ds'
import { bridge } from '@/bridge'
import { ServiceGlyph, connectIntegration, disconnectIntegration, refreshIntegrations, useIntegrations } from '@/features/links'
import { ConnectorGroups } from '@/features/connectors'
import { Group, Page, Row } from './SettingsView'

const SERVICES: { service: Exclude<LinkService, 'notion'>; hint: string; placeholder: string; help: { label: string; url: string } }[] = [
  {
    service: 'linear',
    hint: 'A personal API key. Tanomu reads the issue, its comments, sub-issues, links and images.',
    placeholder: 'lin_api_…',
    help: { label: 'Create a key', url: 'https://linear.app/settings/account/security' },
  },
  {
    service: 'slack',
    hint: 'A user token (xoxp-) from your own Slack app, with history, read and files:read scopes. Tanomu reads the whole thread.',
    placeholder: 'xoxp-…',
    help: { label: 'Create a Slack app', url: 'https://api.slack.com/apps' },
  },
]

/** Linear, Slack and Notion: paste a link to one into the Delegate and Scop reads what's behind it. */
export function IntegrationSettings() {
  const status = useIntegrations((s) => s.status)
  useEffect(() => void refreshIntegrations().catch(() => undefined), [])

  return (
    <Page title="Integrations" lede="Connectors give agents tools in the apps you work in: build in Xcode, read the Figma frame, look up the Sentry crash, file the Linear issue. Sign in once, then pick the projects whose tasks get each one; the rest don’t carry it. Sign-ins stay on this Mac, in the keychain.">
      <ConnectorGroups />
      <Group title="Pasted links">
        {SERVICES.map((entry) => (
          <ServiceRow key={entry.service} {...entry} connected={status?.[entry.service].connected} account={status?.[entry.service].account} loading={!status} />
        ))}
        {/* Notion links read through the Notion connector above: one sign-in, not a second one here. */}
      </Group>
    </Page>
  )
}

/** The row label lays its icon and name out itself (SettingsView.css). */
const serviceLabel = (service: LinkService) => (
  <>
    <ServiceGlyph service={service} />
    {SERVICE_NAMES[service]}
  </>
)

interface ServiceRowProps {
  service: Exclude<LinkService, 'notion'>
  hint: string
  placeholder: string
  help: { label: string; url: string }
  connected?: boolean
  account?: string
  loading: boolean
}

function ServiceRow({ service, hint, placeholder, help, connected, account, loading }: ServiceRowProps) {
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string>()
  const desktop = bridge.platform === 'electron'

  const connect = async () => {
    setBusy(true)
    setProblem(undefined)
    try {
      await connectIntegration(service, token)
      setToken('')
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error))
    } finally {
      setBusy(false)
    }
  }

  const label = serviceLabel(service)

  if (connected) {
    return (
      <Row label={label} hint={account ? `Connected as ${account}` : 'Connected'}>
        <Badge variant="solid" color="green">
          Connected
        </Badge>
        <Button variant="secondary" onClick={() => void disconnectIntegration(service)}>
          Disconnect
        </Button>
      </Row>
    )
  }

  return (
    <Row
      label={label}
      hint={
        problem ?? (
          <>
            {hint}{' '}
            <a href={help.url} target="_blank" rel="noreferrer">
              {help.label}
            </a>
          </>
        )
      }
    >
      {loading ? (
        <Spinner />
      ) : (
        <>
          <Input
            type="password"
            className="mono"
            value={token}
            placeholder={placeholder}
            disabled={!desktop || busy}
            onChange={(event) => setToken(event.target.value)}
            onKeyDown={(event) => event.key === 'Enter' && token.trim() && void connect()}
          />
          <Button variant="primary" disabled={!desktop || busy || !token.trim()} onClick={() => void connect()}>
            {busy ? 'Checking…' : 'Connect'}
          </Button>
        </>
      )}
    </Row>
  )
}

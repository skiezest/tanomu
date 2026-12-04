import { useMemo, type ReactNode } from 'react'
import { connectedEntries, entrySummary, toggleProject, usedIn, type ConnectedEntry, type ConnectorsStatus } from '@shared/connectors'
import { Button, Spinner, Switch } from '@/ds'
import { ArrowRight } from '@/ds/icons'
import { Group, Row } from '@/features/settings/SettingsView'
import { CommandKeys } from '@/features/settings/CommandKeys'
import { useScop } from '@/state/store'
import { ConnectorMark } from './ConnectorMark'
import { customKind } from './brand'
import { useConnectorsStatus } from './ConnectorGroups'
import { connectorRowId, openIntegrations, setClaudeAiProjects, setConnectorProjects } from './connectors'

/** What a row says under a connector's name in a project's settings: what's wrong, or what it does. */
function hintFor(entry: ConnectedEntry, status: ConnectorsStatus): ReactNode {
  if (entry.health === 'ok') return entrySummary(entry, status)
  const problem = entry.health === 'signed-out' ? (entry.kind === 'claude-ai' ? 'Signed out on claude.ai.' : 'Signed out.') : 'Didn’t start the last time Tanomu checked.'
  return <span className="connector__problem">{problem}</span>
}

/**
 * Settings › Project › Connectors: every connector the user has, switched on or off for this project. The same choice
 * as the projects menu on Integrations, seen from the project's side.
 */
export function ProjectConnectors({ projectId }: { projectId: string }) {
  const status = useConnectorsStatus()
  const projects = useScop((s) => s.projects)
  const ids = useMemo(() => projects.map((p) => p.id), [projects])
  const entries = status ? connectedEntries(status) : undefined
  const using = entries?.filter((entry) => usedIn(entry.projects, projectId)).length ?? 0

  const manage = (
    <Button variant="secondary" onClick={() => openIntegrations()}>
      {entries?.length ? 'Manage' : 'Browse connectors'}
      <CommandKeys id="go.connectors" />
    </Button>
  )

  return (
    <Group
      title={entries?.length ? `Connectors · ${using} of ${entries.length}` : 'Connectors'}
      footer={entries?.length ? 'Tasks here get the tools of the connectors switched on. The others stay out of their context.' : undefined}
    >
      {!entries && (
        <Row label="Loading connectors…">
          <Spinner />
        </Row>
      )}
      {entries?.length === 0 && (
        <Row label="No connectors yet" hint="Connect Linear, Figma, Sentry, Xcode and more, then pick the projects that use each one.">
          {manage}
        </Row>
      )}
      {entries?.map((entry) => {
        const on = usedIn(entry.projects, projectId)
        const toggle = () => {
          const next = toggleProject(entry.projects, projectId, ids)
          void (entry.kind === 'claude-ai' ? setClaudeAiProjects(entry.id, next) : setConnectorProjects(entry.id, next))
        }
        const custom = entry.kind === 'custom' ? status?.custom.find((c) => c.id === entry.id) : undefined
        return (
          <Row
            key={entry.key}
            className="connector__row"
            data-off={!on || undefined}
            icon={<ConnectorMark id={custom?.name ?? entry.id} custom={custom && customKind(custom.target)} />}
            label={
              <>
                {entry.name}
                {entry.kind === 'claude-ai' && <span className="connector__source">claude.ai</span>}
              </>
            }
            hint={status && hintFor(entry, status)}
          >
            {entry.health !== 'ok' && (
              <Button variant="secondary" icon={<ArrowRight />} onClick={() => openIntegrations(connectorRowId(entry.key))}>
                Fix
              </Button>
            )}
            <Switch label={`Use ${entry.name} in this project`} checked={on} onChange={toggle} />
          </Row>
        )
      })}
      {!!entries?.length && <Row label="All connectors" hint="Sign in to more, or pick projects for each one, in Integrations.">{manage}</Row>}
    </Group>
  )
}

import { useEffect, useState } from 'react'
import type { AppInfo, LicenceStatus, UpdateState, UpdateStatus } from '@shared/release'
import { Badge, Button, Input, Morph, Segmented, Spinner, Switch } from '@/ds'
import { bridge } from '@/bridge'
import { READY_BODY, cancelUpdateRestart, checkForUpdates, restartToUpdate, updateShortcut, useUpdateStatus, waitingHint, waitingTitle } from '@/features/shipping'
import { Group, Page, Row } from './SettingsView'
import { InstallFromSource } from './InstallFromSource'

export function AboutSettings() {
  const [info, setInfo] = useState<AppInfo>()
  const updates = useUpdateStatus()
  useEffect(() => void bridge.release.info().then(setInfo), [])

  // The version and plan share a card, so About doesn't open on a stack of one-row cards; the update
  // preferences get their own. The lede names the version only when there's no version row.
  return (
    <Page title="About" lede={info && !updates ? `${info.name} ${info.version}` : undefined}>
      <Group title={info?.name ?? 'Tanomu'}>
        {updates && <Version status={updates} />}
        <Licence />
      </Group>
      {updates && updates.state.kind !== 'unavailable' && <UpdatePreferences status={updates} />}
      <InstallFromSource />
      <Group title="Privacy">
        <Row
          label="Your work stays on this Mac"
          hint="No analytics and no crash reports are sent anywhere. Tasks, maps and settings are files on this Mac. Agents reach Anthropic or OpenAI with your own sign-in, and the app asks its update server whether a new version is out."
        />
        <Row label="Logs" hint="Errors and crashes are written here. Attach the folder when you report a bug.">
          <Button variant="secondary" onClick={() => void bridge.release.revealLogs()} disabled={bridge.platform !== 'electron'}>
            Show logs
          </Button>
        </Row>
      </Group>
    </Page>
  )
}

function Version({ status }: { status: UpdateStatus }) {
  return (
    <Row label={<Morph>{headline(status.version, status.state)}</Morph>} hint={detail(status.state)}>
      <UpdateAction state={status.state} />
    </Row>
  )
}

function UpdatePreferences({ status }: { status: UpdateStatus }) {
  const { preferences } = status
  const setPreferences = (next: Partial<UpdateStatus['preferences']>) => void bridge.release.setUpdatePreferences({ ...preferences, ...next })
  return (
    <Group title="Updates">
      <Row label="Update automatically" hint="Checks every few hours and downloads in the background. Nothing installs until you restart or quit.">
        <Switch label="Update automatically" checked={preferences.automatic} onChange={(automatic) => setPreferences({ automatic })} />
      </Row>
      <Row label="Channel" hint="Beta gets new versions first, with rougher edges.">
        <Segmented
          id="update-channel"
          value={preferences.channel}
          onChange={(channel) => setPreferences({ channel })}
          options={[
            { value: 'stable', label: 'Stable' },
            { value: 'beta', label: 'Beta' },
          ]}
        />
      </Row>
    </Group>
  )
}

function UpdateAction({ state }: { state: UpdateState }) {
  switch (state.kind) {
    case 'unavailable':
      return null
    case 'checking':
    case 'available':
    case 'downloading':
      return <Spinner />
    case 'ready':
      return (
        <Button variant="primary" shortcut={updateShortcut('update.restart')} onClick={() => restartToUpdate()}>
          Restart to update
        </Button>
      )
    case 'waiting':
      return (
        <>
          <Button variant="ghost" onClick={cancelUpdateRestart}>
            Cancel
          </Button>
          <Button variant="primary" shortcut={updateShortcut('update.now')} onClick={() => restartToUpdate(true)}>
            Restart now
          </Button>
        </>
      )
    case 'idle':
    case 'error':
      return (
        <Button variant="secondary" onClick={checkForUpdates}>
          Check now
        </Button>
      )
  }
}

function headline(version: string, state: UpdateState): string {
  switch (state.kind) {
    case 'checking':
      return 'Checking for updates…'
    case 'available':
      return `Version ${state.version} found`
    case 'downloading':
      return `Downloading ${state.version} · ${state.percent}%`
    case 'ready':
      return `Version ${state.version} is ready`
    case 'waiting':
      return waitingTitle(state.agents)
    case 'error':
      return 'Couldn’t check for updates'
    case 'idle':
    case 'unavailable':
      return `Version ${version}`
  }
}

function detail(state: UpdateState): string | undefined {
  switch (state.kind) {
    case 'unavailable':
      return state.reason
    case 'idle':
      return state.checkedAt ? `Up to date. Checked ${new Date(state.checkedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.` : undefined
    case 'error':
      return state.message
    case 'ready':
      return state.notes ? `${state.notes} ${READY_BODY}` : READY_BODY
    case 'waiting':
      return waitingHint(state.version)
    case 'available':
      return state.notes
    case 'downloading':
    case 'checking':
      return undefined
  }
}

function Licence() {
  const [status, setStatus] = useState<LicenceStatus>()
  const [key, setKey] = useState('')
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  useEffect(() => void bridge.release.licence().then(setStatus), [])
  if (!status) return null

  const activate = async () => {
    setBusy(true)
    setError(undefined)
    try {
      setStatus(await bridge.release.activateLicence(key))
      setKey('')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  // In the beta there's nothing to buy or manage, so no plan rows.
  if (status.kind === 'unconfigured') return null

  return (
    <>
      {status.kind === 'licensed' || status.kind === 'expired' ? (
        <Row
          label={
            <>
              {status.licence.plan === 'pro' ? 'Pro' : 'Free'}{' '}
              {status.kind === 'expired' ? <Badge color="red">Expired</Badge> : <Badge color="green">Active</Badge>}
            </>
          }
          hint={[status.licence.name, status.licence.email, status.licence.expiresAt && `${status.kind === 'expired' ? 'Ended' : 'Renews or ends'} ${new Date(status.licence.expiresAt).toLocaleDateString()}`].filter(Boolean).join(' · ')}
        >
          <Button variant="ghost" onClick={() => void bridge.release.removeLicence().then(setStatus)}>
            Remove
          </Button>
        </Row>
      ) : (
        <Row label="Free" hint="Every feature is included during the beta." />
      )}
      {status.kind !== 'licensed' && (
        <Row label="Licence key" hint={error ?? 'Paste the key from your purchase email. It’s checked on this Mac, offline.'}>
          <Input value={key} placeholder="Paste key" className="mono" onChange={(e) => setKey(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && key && void activate()} />
          <Button variant="secondary" disabled={!key || busy} onClick={() => void activate()}>
            Activate
          </Button>
        </Row>
      )}
    </>
  )
}

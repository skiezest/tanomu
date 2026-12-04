import { useEffect } from 'react'
import { canCancelInstall, canHurryInstall, type BuildSource, type InstallState } from '@shared/release'
import { Button, Morph, Spinner, Tooltip, cx, formatShortcut } from '@/ds'
import { bridge } from '@/bridge'
import { useScop } from '@/state/store'
import { timeAgo, useNow } from '@/features/board/time'
import { CANCEL_INSTALL_BINDING, INSTALL_BINDING, INSTALL_LOG_BINDING, cancelInstall, hurryInstall, installBuild, refreshInstall, showInstallLog, useInstall, useUpdates } from '@/features/shipping'
import { pendingCopy, pendingHint, phaseOf, shortSha, stepCopy, stepHint, tilde } from '@/features/shipping/installCopy'
import { Group, Row } from './SettingsView'
import './InstallFromSource.css'

type Running = Extract<InstallState, { kind: 'running' }>
/** The bindings in effect (Settings › Shortcuts can change them): `binding` for tooltips, `keys` for a button's hint. */
type Keys = { binding: (id: string) => string | undefined; keys: (id: string) => string | undefined }

const DEFAULTS: Record<string, string> = {
  'install.start': INSTALL_BINDING,
  'install.now': INSTALL_BINDING,
  'install.cancel': CANCEL_INSTALL_BINDING,
  'install.log': INSTALL_LOG_BINDING,
}

const PHASES = ['Checks', 'Build', 'Restart'] as const

/**
 * Settings › About for a Scop built from its own checkout (scripts/install-scop.mjs): what this copy
 * was built from, what the checkout has since, and an Install button that runs the script and shows
 * its steps. Hidden for a release from the update feed, which has no checkout.
 */
export function InstallFromSource() {
  const status = useInstall((s) => s.status)
  const agents = useScop((s) => s.tasks.filter((t) => t.agent.state === 'running').length)
  const keybindings = useScop((s) => s.settings.keybindings)
  // A downloaded update takes ⌘⇧U first (commands.ts), so Install doesn't show the keys then.
  const updatePending = useUpdates((s) => s.status?.state.kind === 'ready' || s.status?.state.kind === 'waiting')
  // The checkout moves on while Scop runs: read it again whenever the page opens.
  useEffect(refreshInstall, [])

  if (!status || (!status.source && !status.problem)) return null
  const binding = (id: string) => (id === 'install.start' && updatePending ? undefined : (keybindings[id] ?? DEFAULTS[id]) || undefined)
  const keys: Keys = { binding, keys: (id) => (binding(id) ? formatShortcut(binding(id)!).join('') : undefined) }

  return (
    <Group title="Install from source">
      {status.source ? (
        <>
          <BuiltRow source={status.source} keys={keys} />
          <ActionRow source={status.source} state={status.state} agents={agents} keys={keys} />
        </>
      ) : (
        <Row label="Can’t build from source" hint={status.problem} />
      )}
    </Group>
  )
}

function BuiltRow({ source, keys }: { source: BuildSource; keys: Keys }) {
  const { built } = source
  useNow(60_000) // "2h ago" stays current
  return (
    <Row
      label={
        built ? (
          <>
            Built from {built.branch} at <code className="install__sha">{shortSha(built.commit)}</code>
          </>
        ) : (
          'Development build'
        )
      }
      hint={
        built
          ? [tilde(source.checkout), built.at && timeAgo(built.at), built.dirty && 'with uncommitted changes'].filter(Boolean).join(' · ')
          : `Runs ${tilde(source.checkout)} on ${source.branch}`
      }
    >
      <Tooltip label="Open the install log" shortcut={keys.binding('install.log')}>
        <Button variant="ghost" onClick={showInstallLog} disabled={bridge.platform !== 'electron'}>
          Install log
        </Button>
      </Tooltip>
    </Row>
  )
}

function ActionRow({ source, state, agents, keys }: { source: BuildSource; state: InstallState; agents: number; keys: Keys }) {
  if (state.kind === 'running') return <Progress state={state} keys={keys} />

  if (state.kind === 'failed') {
    return (
      <Row
        label="Install failed"
        hint={
          <>
            <span className="install__error">{state.message}</span>
            {state.detail && <span className="install__output">{state.detail}</span>}
          </>
        }
      >
        <Button variant="secondary" shortcut={keys.keys('install.start')} onClick={installBuild}>
          Try again
        </Button>
      </Row>
    )
  }

  const pending = pendingCopy(source)
  const more = (source.aheadCount ?? 0) - source.ahead.length
  return (
    <>
      <Row
        label={state.kind === 'installed' ? `Installed ${source.branch} at ${shortSha(source.head)}` : pending.label}
        hint={state.kind === 'installed' ? 'The new build is open from /Applications/Tanomu.app.' : pendingHint(source, agents)}
      >
        <Button variant={pending.fresh ? 'primary' : 'secondary'} shortcut={keys.keys('install.start')} onClick={installBuild}>
          {pending.fresh ? 'Install' : 'Reinstall'}
        </Button>
      </Row>
      {source.ahead.length > 0 && (
        <ul className="install__commits settings__row-extra">
          {source.ahead.map((commit) => (
            <li key={commit.sha} className="install__commit">
              <code className="install__sha">{commit.sha}</code>
              <span className="install__subject">{commit.subject}</span>
            </li>
          ))}
          {more > 0 && <li className="install__more">and {more} more</li>}
        </ul>
      )}
    </>
  )
}

function Progress({ state, keys }: { state: Running; keys: Keys }) {
  const now = useNow(1000)
  const secondsLeft = state.restartAt ? Math.ceil((Date.parse(state.restartAt) - now) / 1000) : undefined
  const hint = stepHint(state)
  const phase = phaseOf(state)
  const waiting = canHurryInstall(state)
  const cancellable = canCancelInstall(state)

  return (
    <>
      <Row
        label={
          <span className="install__step">
            <Spinner size={12} />
            <Morph>{stepCopy(state, secondsLeft)}</Morph>
          </span>
        }
        hint={hint && <span className={cx(hint.output && 'install__output')}>{hint.text}</span>}
      >
        {cancellable && (
          <Tooltip label="Cancel the install" shortcut={keys.binding('install.cancel')}>
            <Button variant={waiting ? 'ghost' : 'secondary'} onClick={cancelInstall}>
              Cancel
            </Button>
          </Tooltip>
        )}
        {waiting && (
          <Button variant="primary" shortcut={keys.keys('install.now')} onClick={hurryInstall}>
            Restart now
          </Button>
        )}
      </Row>
      <ol className="install__phases settings__row-extra" aria-label="Install progress">
        {PHASES.map((label, i) => (
          <li key={label} className="install__phase" data-state={i < phase ? 'done' : i === phase ? 'active' : 'todo'} aria-current={i === phase ? 'step' : undefined}>
            {label}
          </li>
        ))}
      </ol>
    </>
  )
}

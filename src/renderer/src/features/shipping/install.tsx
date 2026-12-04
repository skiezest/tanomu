import { useEffect, useRef } from 'react'
import { create } from 'zustand'
import { canCancelInstall, canHurryInstall, type InstallStatus } from '@shared/release'
import { ArrowDownToLine } from '@/ds/icons'
import { Button, dismissToast, formatShortcut, toast } from '@/ds'
import { bridge } from '@/bridge'
import { useScop } from '@/state/store'
import { shortSha, waitBody } from './installCopy'

/** ⌘⇧U installs; pressed again while Scop waits to restart, it restarts now. */
export const INSTALL_BINDING = 'mod+shift+u'
export const CANCEL_INSTALL_BINDING = 'mod+shift+backspace'
export const INSTALL_LOG_BINDING = 'g l'

/** Settings › About › Install from source, live. Undefined until main answers. */
export const useInstall = create<{ status?: InstallStatus }>(() => ({}))

const status = () => useInstall.getState().status
const failed = (title: string) => (error: unknown) => void toast({ title, body: error instanceof Error ? error.message : String(error) })
/** ⌘⇧U as the user has it bound: the key that restarts now while Scop waits. */
const installShortcut = () => {
  const binding = useScop.getState().settings.keybindings['install.now'] ?? INSTALL_BINDING
  return binding ? formatShortcut(binding).join('') : undefined
}
const onAbout = () => {
  const view = useScop.getState().view
  return view.kind === 'settings' && view.section === 'about'
}

/** This copy knows the checkout it came from, and no install is running. */
export const canInstall = () => !!status()?.source && status()?.state.kind !== 'running'
export const canHurry = () => !!status() && canHurryInstall(status()!.state)
export const canCancel = () => !!status() && canCancelInstall(status()!.state)

/** Starts an install and shows it where its progress is: Settings › About. */
export function installBuild(): void {
  if (!onAbout()) useScop.getState().navigate({ kind: 'settings', section: 'about' })
  if (status()?.state.kind === 'running') return
  bridge.release.installBuild().then(set, failed('Couldn’t start the install'))
}

export const cancelInstall = () => void bridge.release.cancelInstall().then(set, failed('Couldn’t cancel the install'))
export const hurryInstall = () => void bridge.release.hurryInstall().then(set, failed('Couldn’t restart now'))
export const showInstallLog = () => void bridge.release.showInstallLog().catch(failed('Couldn’t open the install log'))
export const refreshInstall = () => void bridge.release.installStatus().then(set, () => undefined)

function set(next: InstallStatus): void {
  useInstall.setState({ status: next })
}

/**
 * After a task's branch is merged locally: when that's the checkout and branch this copy of Scop
 * is built from, offer to install the result.
 */
export async function offerInstallAfterMerge(repo: string, base: string): Promise<void> {
  const next = await bridge.release.installStatus().catch(() => undefined)
  if (!next) return
  set(next)
  const source = next.source
  if (!source || next.state.kind === 'running' || source.branch !== base || trim(source.checkout) !== trim(repo)) return
  let id = ''
  id = toast(
    {
      title: `Merged into ${base}`,
      body: 'Install this build of Tanomu? It checks and builds first, then restarts.',
      icon: <ArrowDownToLine />,
      action: (
        <Button
          size="sm"
          variant="primary"
          onClick={() => {
            dismissToast(id)
            installBuild()
          }}
        >
          Install
        </Button>
      ),
    },
    30_000,
  )
}

const trim = (path: string) => path.replace(/\/+$/, '')


/**
 * Keeps the install status live, and speaks up when you're not on Settings › About: the restart
 * notice (with Cancel and Restart now) and a failure.
 */
export function InstallPrompt() {
  const state = useInstall((s) => s.status?.state)
  const source = useInstall((s) => s.status?.source)
  const notice = useRef<string | undefined>(undefined)
  /** The step last seen, so a failure is reported once, as it happens, not again when the window reloads. */
  const last = useRef<string | undefined>(undefined)
  /** The install whose wait for agents was announced, so it's said once per install. */
  const announced = useRef<string | undefined>(undefined)
  /** That announcement, closed once the wait ends (Restart now, or the agents finished). */
  const waiting = useRef<string | undefined>(undefined)

  useEffect(() => {
    refreshInstall()
    return bridge.release.onInstall(set)
  }, [])

  const step = state?.kind === 'running' ? state.step : state?.kind
  const agents = state?.kind === 'running' ? state.agents : undefined
  const startedAt = state?.kind === 'running' ? state.startedAt : undefined
  useEffect(() => {
    if (step !== 'wait' && waiting.current) {
      dismissToast(waiting.current)
      waiting.current = undefined
    }
    // Waiting for agents (often an install a task's agent started): say so, with the button that skips the wait.
    if (step !== 'wait' || !startedAt || announced.current === startedAt || onAbout()) return
    announced.current = startedAt
    waiting.current = toast(
      {
        title: 'A new build is ready',
        body: waitBody(agents),
        icon: <ArrowDownToLine />,
        action: (
          <Button size="sm" variant="primary" shortcut={installShortcut()} onClick={hurryInstall}>
            Restart now
          </Button>
        ),
      },
      20_000,
    )
  }, [step, startedAt, agents])

  useEffect(() => {
    if (step === 'notice' && !notice.current && !onAbout()) {
      notice.current = toast(
        {
          title: 'Restarting Tanomu',
          body: `In a few seconds, to install ${source ? `${source.branch} at ${shortSha(source.head)}` : 'the new build'}.`,
          icon: <ArrowDownToLine />,
          action: (
            <>
              <Button size="sm" variant="ghost" onClick={cancelInstall}>
                Cancel
              </Button>
              <Button size="sm" variant="primary" onClick={hurryInstall}>
                Restart now
              </Button>
            </>
          ),
        },
        12_000,
      )
    }
    if (step !== 'notice' && notice.current) {
      dismissToast(notice.current)
      notice.current = undefined
    }
    const ran = last.current !== undefined && last.current !== 'idle' && last.current !== 'failed' && last.current !== 'installed'
    last.current = step
    if (state?.kind === 'failed' && ran && !onAbout()) {
      toast({
        title: 'Couldn’t install Tanomu',
        body: state.message,
        action: (
          <Button size="sm" variant="secondary" onClick={() => useScop.getState().navigate({ kind: 'settings', section: 'about' })}>
            Details
          </Button>
        ),
      })
    }
    // Only a change of step speaks; the source refreshing underneath it doesn't.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step])

  return null
}

import { useEffect, useRef } from 'react'
import { ArrowDownToLine } from '@/ds/icons'
import { Button, dismissToast, formatShortcut, toast, updateToast } from '@/ds'
import { useScop } from '@/state/store'
import { READY_BODY, waitingBody, waitingTitle } from './updateCopy'
import { followUpdates, restartToUpdate, useUpdates } from './useUpdates'

const SHOW_FOR = 10 * 60 * 1000
/** ⌘⇧U restarts to update once one is downloaded, and again while it waits, restarts now. Install from source shares it: a release build has no source to install. */
export const UPDATE_BINDING = 'mod+shift+u'

/** The keys a user has bound to an update command, as shown on its button. */
export const updateShortcut = (id: 'update.restart' | 'update.now') => {
  const binding = useScop.getState().settings.keybindings[id] ?? UPDATE_BINDING
  return binding ? formatShortcut(binding).join('') : undefined
}
const onAbout = () => {
  const view = useScop.getState().view
  return view.kind === 'settings' && view.section === 'about'
}

/**
 * Offers a restart once an update has downloaded, one toast per version, and while Restart to
 * update waits for running agents, says so with Restart now (Cancel is in Settings › About, the app menu and ⌘⇧⌫). Ignoring the offer is fine:
 * the update installs the next time the app quits, and Settings › About keeps the button.
 */
export function UpdatePrompt() {
  const state = useUpdates((s) => s.status?.state)
  const offered = useRef<string | undefined>(undefined)
  const offer = useRef<string | undefined>(undefined)
  const wait = useRef<string | undefined>(undefined)

  useEffect(followUpdates, [])

  const ready = state?.kind === 'ready' ? state.version : undefined
  const waiting = state?.kind === 'waiting' ? state.version : undefined
  const agents = state?.kind === 'waiting' ? state.agents : 0

  useEffect(() => {
    if (!ready || offered.current === ready) return
    offered.current = ready
    offer.current = toast(
      {
        title: `Version ${ready} is ready`,
        body: READY_BODY,
        icon: <ArrowDownToLine />,
        action: (
          <Button size="sm" variant="primary" shortcut={updateShortcut('update.restart')} onClick={() => restartToUpdate()}>
            Restart to update
          </Button>
        ),
      },
      SHOW_FOR,
    )
  }, [ready])

  useEffect(() => {
    if (!waiting) {
      if (wait.current) dismissToast(wait.current)
      wait.current = undefined
      return
    }
    if (offer.current) dismissToast(offer.current)
    offer.current = undefined
    if (wait.current) return updateToast(wait.current, { title: waitingTitle(agents) })
    // Settings › About shows the wait in its own row, with Cancel.
    if (onAbout()) return
    wait.current = toast(
      {
        title: waitingTitle(agents),
        body: waitingBody(waiting),
        icon: <ArrowDownToLine />,
        action: (
          <Button size="sm" variant="primary" shortcut={updateShortcut('update.now')} onClick={() => restartToUpdate(true)}>
            Restart now
          </Button>
        ),
      },
      SHOW_FOR,
    )
  }, [waiting, agents])

  return null
}

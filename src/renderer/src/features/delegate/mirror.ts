import type { Settings } from '@shared/types'
import { applyPatch, diffSnapshot, type PanelSnapshot } from '@shared/panel'
import { bridge } from '@/bridge'
import { owned, runOwned } from '@/state/owner'
import { useScop, type ScopState } from '@/state/store'
import { changeIds, mirrorChanges } from './changes'
import { useDelegateTurns } from './delegate'

/** How often the panel hears of changes at most: agents stream many a second. */
const PUBLISH_MS = 60

/** The one store action the panel's own controls use (the model picker). Everything else it does is an owned action of a feature. */
const updateSettings = owned('settings.update', (patch: Partial<Settings>) => useScop.getState().updateSettings(patch))

function snapshot(): PanelSnapshot {
  const s = useScop.getState()
  return {
    projects: s.projects,
    tasks: s.tasks,
    delegate: s.delegate,
    delegateHistory: s.delegateHistory ?? [],
    settings: s.settings,
    activeProjectId: s.activeProjectId,
    turns: useDelegateTurns.getState(),
    ...changeIds(),
  }
}

/**
 * The main window's side of the menu bar panel: while a panel is on screen it sends it what
 * the Delegate shows (everything once, then only what changed), and it runs the owned
 * actions the panel asks for. Called once, after the workspace has loaded.
 */
export function startPanelOwner(): void {
  let sent: PanelSnapshot | undefined
  let seq = 0
  let timer: number | undefined
  let stopWatching: (() => void)[] = []

  const publish = () => {
    timer = undefined
    const next = snapshot()
    const patch = diffSnapshot(sent, next, sent ? seq + 1 : 0)
    if (!patch) return
    sent = next
    seq = patch.seq
    void bridge.panel.publish(patch).catch(() => undefined)
  }
  const soon = () => {
    timer ??= window.setTimeout(publish, PUBLISH_MS)
  }

  const watch = (watching: boolean) => {
    for (const stop of stopWatching) stop()
    stopWatching = []
    window.clearTimeout(timer)
    timer = undefined
    sent = undefined
    if (!watching) return
    publish()
    stopWatching = [useScop.subscribe(soon), useDelegateTurns.subscribe(soon)]
  }

  bridge.panel.onWatch(watch)
  bridge.panel.onCall(({ id, name, args }) => {
    void runOwned(name, args).then(
      (value) => bridge.panel.settle(id, { ok: true, value }),
      (error: unknown) => bridge.panel.settle(id, { ok: false, error: error instanceof Error ? error.message : String(error) }),
    )
  })
  // A panel may already be open: this page was reloaded, or the panel started it.
  void bridge.panel.watching().then((watching) => watching && watch(true))
}

/**
 * The panel's side: its store becomes a copy of the owner's, replaced as patches arrive, and
 * its actions stop writing. Resolves once the first copy is in, so the panel never shows an
 * empty workspace of its own.
 */
export function startPanelMirror(): Promise<void> {
  // The store's actions would change only this copy, which the next patch overwrites: they do nothing here.
  const state = useScop.getState()
  const inert = Object.fromEntries(
    Object.entries(state)
      .filter(([, value]) => typeof value === 'function')
      .map(([name]) => [name, () => console.warn(`The menu bar panel mirrors the main window; "${name}" does nothing here.`)]),
  )
  useScop.setState({ ...inert, updateSettings } as unknown as Partial<ScopState>)
  // As in the main window: handy for debugging.
  ;(window as unknown as { __scop: typeof useScop }).__scop = useScop

  return new Promise((resolve) => {
    let current: { snapshot: PanelSnapshot; seq: number } | undefined
    bridge.panel.onPatch((patch) => {
      const next = applyPatch(current, patch)
      if (next === 'resync') {
        current = undefined
        return void bridge.panel.ready()
      }
      current = next
      const { turns, undoable, confirmable, ...workspace } = next.snapshot
      mirrorChanges(undoable, confirmable)
      useScop.setState(workspace)
      useDelegateTurns.setState(turns, true)
      resolve()
    })
    void bridge.panel.ready()
  })
}

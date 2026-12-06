import { useEffect } from 'react'
import { skipsReview } from '@shared/approval'
import { useFixes } from '@/features/fixes'
import { useInstall, useUpdates } from '@/features/shipping'
import { menuAccelerator, type NativeCommand, type NativeState } from '@shared/native'
import { bridge } from '@/bridge'
import { waitingItems } from '@/features/delegate'
import { PROPERTIES_PANE, taskPrLink } from '@/features/board'
import { layoutOf } from '@/features/board/listView'
import { isStageShowing, useStage } from '@/features/stage'
import { isGraphShowing, isMapsSidebarShowing, useGraphChoice } from '@/features/maps'
import { useLimits } from '@/features/limits'
import { shownProviders, type UsageLimits } from '@shared/limits'
import { taskKey, useScop } from '@/state/store'
import { isParked, showDelegate, useStrip } from '@/state/strip'
import { isPeeking, isTypingTarget, usePanes } from '@/ds'
import { canRun } from './canRun'
import { bindingFor, commands } from './commands'

/** Plan Usage in the View menu lights up once a provider has limits to show. */
const hasLimits = (limits: UsageLimits) => shownProviders(limits).length > 0

/** How long the app must sit still before the menu bar hears about it: agents stream many changes a second. */
const SETTLE_MS = 120

/**
 * Keeps the Mac's side of Scop (the menu bar, the Dock badge, the window's title) in step
 * with the app, and runs what the menu bar and the Dock menu ask for. The menu's items are
 * the same commands as the palette's, so a shortcut rebound in Settings shows there too.
 */
export function useNative() {
  useEffect(() => {
    if (bridge.platform !== 'electron') return
    let sent = ''
    let timer: number | undefined
    const sync = () => {
      const state = nativeState()
      const json = JSON.stringify(state)
      if (json === sent) return
      sent = json
      void bridge.native.sync(state).catch(() => (sent = ''))
    }
    const soon = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(sync, SETTLE_MS)
    }
    sync()
    const stopWatching = [useScop.subscribe(soon), useStage.subscribe(soon), usePanes.subscribe(soon), useStrip.subscribe(soon), useGraphChoice.subscribe(soon), useFixes.subscribe(soon), useInstall.subscribe(soon), useUpdates.subscribe(soon), useLimits.subscribe((now, before) => hasLimits(now.limits) !== hasLimits(before.limits) && soon()), bridge.native.onCommand(runNativeCommand)]
    // Whether a command can run can depend on where the keyboard is (Back is Home in a text field).
    window.addEventListener('focusin', soon)
    window.addEventListener('focusout', soon)
    return () => {
      window.clearTimeout(timer)
      for (const stop of stopWatching) stop()
      window.removeEventListener('focusin', soon)
      window.removeEventListener('focusout', soon)
    }
  }, [])

  // Older macOS draws smaller traffic lights: the top bar leaves less room for them.
  useEffect(() => {
    if (bridge.appearance.smallTrafficLights) document.documentElement.dataset.smallTrafficLights = ''
  }, [])

  // Full screen has no traffic lights: the top bar stops leaving room for them.
  useEffect(
    () =>
      bridge.native.onFullScreen((fullScreen) => {
        if (fullScreen) document.documentElement.dataset.fullscreen = ''
        else delete document.documentElement.dataset.fullscreen
      }),
    [],
  )
}

/** What the Mac should show right now. */
function nativeState(): NativeState {
  const s = useScop.getState()
  const project = s.projects.find((p) => p.id === s.activeProjectId)
  const task = s.view.kind === 'task' || s.view.kind === 'review' ? s.tasks.find((t) => t.id === (s.view as { taskId: string }).taskId) : undefined
  const pr = task && taskPrLink(task)
  const typing = isTypingTarget(document.activeElement)
  return {
    commands: Object.fromEntries(
      commands.map((command) => {
        const accelerator = menuAccelerator(bindingFor(command), command.alternate)
        // Dimmed while typing too when the keys belong to the text field (⌘← is Home there), so the menu doesn't take them.
        return [command.id, { enabled: canRun(command, typing), ...(accelerator && { accelerator }) }]
      }),
    ),
    showing: {
      sidebar: isMapsSidebarShowing(),
      delegate: s.delegateOpen && !isParked('delegate'),
      stage: !!task && s.view.kind === 'task' && isStageShowing(task),
      list: layoutOf(project) === 'list',
      properties: isPeeking(PROPERTIES_PANE),
      graph: isGraphShowing(),
    },
    theme: s.settings.theme,
    projects: s.projects.map(({ id, name }) => ({ id, name })),
    activeProjectId: s.activeProjectId,
    skipReview: !!project && skipsReview(project),
    title: task && project ? `${taskKey(project, task)} ${task.title}` : (project?.name ?? 'Tanomu'),
    ...(project?.repoPath && { folder: project.repoPath }),
    waiting: waitingItems(s.tasks, s.projects).length,
    ...(task && pr && { share: { title: task.title, url: pr.url } }),
  }
}

/** Runs a menu bar or Dock menu choice. A command that can't run right now is ignored, as its key would be. */
function runNativeCommand({ id, arg }: NativeCommand): void {
  const s = useScop.getState()
  switch (id) {
    case 'theme.set':
      if (arg === 'dark' || arg === 'light' || arg === 'system') s.updateSettings({ theme: arg })
      return
    case 'project.switch':
      if (arg && s.projects.some((p) => p.id === arg)) s.setProject(arg)
      return
    case 'delegate.show':
      return showDelegate()
  }
  const command = commands.find((c) => c.id === id)
  if (command && (command.when?.() ?? true)) command.run()
}

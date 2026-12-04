import type { StageSurface } from '@shared/bridge'
import type { Project, Task } from '@shared/types'
import { bridge } from '@/bridge'
import { closePeek, isPaneNarrow, peekPane, toast } from '@/ds'
import { newId, now } from '@/state/ids'
import { useScop } from '@/state/store'
import { defaultPrefs, setStageState, useStage } from './stageStore'

export const STAGE_TOGGLE_BINDING = 'mod+shift+s'
export const STAGE_CONTROL_BINDING = 'mod+shift+o'
export const STAGE_MAC_BINDING = 'mod+shift+m'
export const STAGE_MAC_ACCESS_BINDING = 'mod+shift+w'

export function stagePrefs(taskId: string) {
  return useStage.getState().prefs[taskId] ?? defaultPrefs()
}

export function toggleStage(taskId: string, open: boolean): void {
  useStage.getState().setPrefs(taskId, { open })
}

/** The Stage's id among the side panes (ds/useNarrow): a task view too narrow for it opens it over the task instead. */
export const STAGE_PANE = 'stage'

/** Shows or hides the Stage the way the user sees it: beside the task, or over it while the task view is too narrow. */
export function showStage(taskId: string, open: boolean): void {
  if (!isPaneNarrow(STAGE_PANE)) return toggleStage(taskId, open)
  if (open) peekPane(STAGE_PANE)
  else closePeek(STAGE_PANE)
}

export function setStageTab(taskId: string, tab: StageSurface): void {
  useStage.getState().setPrefs(taskId, { tab })
}

const controllerOf = (taskId: string) => useStage.getState().tasks[taskId]?.state?.controller ?? 'agent'

/** Opens the task's Stage on its Mac window. */
export function showMacWindow(taskId: string): void {
  useStage.getState().setPrefs(taskId, { open: true, tab: 'mac' })
  if (isPaneNarrow(STAGE_PANE)) peekPane(STAGE_PANE)
}

/** Asks macOS for the permissions Scop Window Control needs, opening System Settings at the first one missing. */
export async function requestMacAccess(): Promise<void> {
  try {
    const access = await bridge.stage.macAccess(true)
    toast({ title: access.accessibility && access.screenRecording ? 'Window control is allowed' : 'Turn on Tanomu Window Control in System Settings' })
  } catch (error) {
    toast({ title: (error as Error).message })
  }
}

/** Takes control from the agent, or hands it back. */
export async function toggleControl(taskId: string): Promise<void> {
  if (controllerOf(taskId) === 'user') await handBack(taskId)
  else await takeControl(taskId)
}

/** Take-overs on their way, so a click and the keys right after it ask once. */
const taking = new Map<string, Promise<boolean>>()

/**
 * Makes sure the user has control before their input goes through: interacting
 * with the Stage is what takes it over. Resolves false if it couldn't.
 */
export function takeControl(taskId: string): Promise<boolean> {
  if (controllerOf(taskId) === 'user') return Promise.resolve(true)
  const pending = taking.get(taskId)
  if (pending) return pending
  const request = bridge.stage.takeOver(taskId).then(
    (state) => {
      setStageState(state)
      return true
    },
    (error: Error) => {
      toast({ title: error.message })
      return false
    },
  )
  taking.set(taskId, request)
  void request.finally(() => taking.delete(taskId))
  return request
}

/** Gives control back to the agent. */
export async function handBack(taskId: string): Promise<void> {
  try {
    setStageState(await bridge.stage.handBack(taskId))
  } catch (error) {
    toast({ title: (error as Error).message })
  }
}

/** Saves what the Stage shows into the task's thread. */
export async function snapshotToThread(task: Task, project: Project, surface: StageSurface): Promise<void> {
  try {
    const attachment = await bridge.stage.snapshot(task.id, surface, project.id)
    useScop.getState().appendEntry(task.id, { id: newId(), createdAt: now(), kind: 'screenshot', attachment, caption: 'Snapshot from the Stage', source: surface === 'mac' ? 'screen' : surface })
    toast({ title: 'Snapshot added to the thread' })
  } catch (error) {
    toast({ title: (error as Error).message })
  }
}

import type { ScopBridge } from '@shared/bridge'

/**
 * How ScopBridge travels over Electron IPC. Shared by the main process and the
 * preload script so channel names are derived in one place: every async bridge
 * method `area.method` is an `ipcMain.handle` channel named "area:method".
 */

export type InvokableArea = Exclude<keyof ScopBridge, 'platform'>

type AsyncMethodKeys<T> = {
  [K in keyof T]: T[K] extends (...args: never[]) => Promise<unknown> ? K : never
}[keyof T] &
  string

/** The request/response methods of a bridge area (listener registrations like `onEvent` excluded). */
export type AreaHandlers<A extends InvokableArea> = Pick<ScopBridge[A], AsyncMethodKeys<ScopBridge[A]>>

export type AreaMethod<A extends InvokableArea> = keyof AreaHandlers<A> & string

export function channel(area: InvokableArea, method: string): string {
  return `${area}:${method}`
}

/** Main → renderer push channel for AgentEvents. */
export const AGENT_EVENT_CHANNEL = 'agent:event'

/** Main → renderer push channel for DelegateEvents. */
export const DELEGATE_EVENT_CHANNEL = 'delegate:event'

/** Main → renderer push channel for EvalEvents. */
export const EVAL_EVENT_CHANNEL = 'evals:event'

/** Main → renderer push channel for VoiceEvents. */
export const VOICE_EVENT_CHANNEL = 'voice:event'

/** Main → renderer push channel for StageEvents (frames, agent actions, who drives). */
export const STAGE_EVENT_CHANNEL = 'stage:event'

/** Main → renderer push channel for ReviewEvents (a watched worktree changed). */
export const REVIEW_EVENT_CHANNEL = 'review:event'

/** Main → renderer: something to read while a one-click fix runs (FixProgress). */
export const FIX_PROGRESS_CHANNEL = 'fixes:progress'

/** Main → renderer push channel for PrEvents (a watched pull request was checked). */
export const PR_EVENT_CHANNEL = 'pr:event'

/** Main → renderer: a folder to open as a project (Open Recent, the Dock icon, `open -a Scop <folder>`). */
export const OPEN_FOLDER_CHANNEL = 'files:open-folder'

/** Main → renderer: a three-finger swipe on the window, as 'back' or 'forward'. */
export const SWIPE_CHANNEL = 'gestures:swipe'

/** Main → renderer push channel for UpdateStatus changes. */
export const UPDATE_EVENT_CHANNEL = 'release:update'

/** Main → renderer: a menu bar or Dock menu item was chosen (a NativeCommand). */
export const NATIVE_COMMAND_CHANNEL = 'native:command'

/** Main → renderer: the window entered or left full screen. */
export const FULL_SCREEN_CHANNEL = 'native:full-screen'

/** Main → the main window: a menu bar panel wants patches (true) or went away (false). */
export const PANEL_WATCH_CHANNEL = 'panel:watch'

/** Main → the main window: the panel asks for an owned action to be run (a PanelCall). */
export const PANEL_CALL_CHANNEL = 'panel:do'

/** Main → the panel: what changed in the main window (a PanelPatch). */
export const PANEL_PATCH_CHANNEL = 'panel:patch'

/** Main → the panel: it came on screen. */
export const PANEL_SHOW_CHANNEL = 'panel:show'

/** Main → renderer push channel for UsageLimits changes. */
export const LIMITS_EVENT_CHANNEL = 'limits:change'

/** Main → renderer: disk space ran low (a SpaceReport). */
export const DISK_LOW_CHANNEL = 'disk:low'

/** Main → renderer push channel for InstallStatus changes. */
export const INSTALL_EVENT_CHANNEL = 'release:install'

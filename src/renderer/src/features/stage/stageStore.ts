import { create } from 'zustand'
import type { StageAction, StageEvent, StageSize, StageState, StageSurface } from '@shared/bridge'
import type { ID } from '@shared/types'
import { bridge } from '@/bridge'
import { addToTrail, pruneTrail } from './trail'

/** The latest frame of a task's surface. Kept out of React state: the screen draws it directly. */
export interface StageFrame {
  surface: StageSurface
  data: string
  size: StageSize
}

interface TaskStage {
  state?: StageState
  /** Markers on each surface, newest last. */
  trail: Record<StageSurface, StageAction[]>
  /** Last few actions on each surface, for the breadcrumb. */
  recent: Record<StageSurface, StageAction[]>
  problem?: { surface: StageSurface; message: string }
  /** When the agent last acted on each surface, to point the user at the busy tab. */
  activeAt: Partial<Record<StageSurface, number>>
  /** Where the agent's pointer last was on each surface, so its pointer stands there when the Stage opens (outlives the fading trail). */
  pointer: Partial<Record<StageSurface, StageAction>>
}

/** Per-task Stage preferences, remembered on this machine. */
export interface StagePrefs {
  open: boolean
  tab: StageSurface
  /** Width of the Stage as a percentage of the task view. */
  size: number
}

interface StageStore {
  tasks: Record<ID, TaskStage>
  prefs: Record<ID, StagePrefs>
  setPrefs(taskId: ID, patch: Partial<StagePrefs>): void
}

const PREFS_KEY = 'scop.stage.v1'
const RECENT_LENGTH = 4
export const DEFAULT_STAGE_SIZE = 46

const emptyStage = (): TaskStage => ({ trail: { browser: [], simulator: [], mac: [] }, recent: { browser: [], simulator: [], mac: [] }, activeAt: {}, pointer: {} })

export const useStage = create<StageStore>((set) => ({
  tasks: {},
  prefs: readPrefs(),
  setPrefs: (taskId, patch) =>
    set((s) => {
      const prefs = { ...s.prefs, [taskId]: { ...defaultPrefs(), ...s.prefs[taskId], ...patch } }
      writePrefs(prefs)
      return { prefs }
    }),
}))

export function defaultPrefs(): StagePrefs {
  return { open: false, tab: 'browser', size: DEFAULT_STAGE_SIZE }
}

/* ───────── Frames ───────── */

const frames = new Map<ID, StageFrame>()
const frameListeners = new Map<ID, Set<(frame: StageFrame) => void>>()

export function latestFrame(taskId: ID): StageFrame | undefined {
  return frames.get(taskId)
}

export function onFrame(taskId: ID, listener: (frame: StageFrame) => void): () => void {
  const set = frameListeners.get(taskId) ?? new Set()
  set.add(listener)
  frameListeners.set(taskId, set)
  return () => set.delete(listener)
}

/* ───────── Events ───────── */

let subscribed = false

/** Starts folding Stage events into the store (once). */
export function subscribeStage(): void {
  if (subscribed) return
  subscribed = true
  bridge.stage.onEvent(applyStageEvent)
}

export function applyStageEvent(event: StageEvent): void {
  if (event.type === 'frame') {
    const frame = { surface: event.surface, data: event.data, size: event.size }
    frames.set(event.taskId, frame)
    frameListeners.get(event.taskId)?.forEach((listener) => listener(frame))
    if (useStage.getState().tasks[event.taskId]?.problem?.surface === event.surface) patchTask(event.taskId, () => ({ problem: undefined }))
    return
  }
  if (event.type === 'state') {
    patchTask(event.state.taskId, () => ({ state: event.state }))
    return
  }
  if (event.type === 'problem') {
    patchTask(event.taskId, () => ({ problem: { surface: event.surface, message: event.message } }))
    return
  }
  // Stamped with this clock, so markers fade on time whatever the machine's clock says.
  const now = Date.now()
  const { surface } = event
  const action = { ...event.action, at: now }
  patchTask(event.taskId, (stage) => {
    const trail = action.x === undefined ? pruneTrail(stage.trail[surface], now) : addToTrail(stage.trail[surface], action, now)
    return {
      trail: { ...stage.trail, [surface]: trail },
      recent: { ...stage.recent, [surface]: [...stage.recent[surface], action].slice(-RECENT_LENGTH) },
      activeAt: action.by === 'agent' ? { ...stage.activeAt, [surface]: now } : stage.activeAt,
      pointer: action.by === 'agent' && action.x !== undefined ? { ...stage.pointer, [surface]: action } : stage.pointer,
    }
  })
}

export function setStageState(state: StageState): void {
  patchTask(state.taskId, () => ({ state }))
}

export function clearProblem(taskId: ID): void {
  patchTask(taskId, () => ({ problem: undefined }))
}

function patchTask(taskId: ID, patch: (stage: TaskStage) => Partial<TaskStage>): void {
  useStage.setState((s) => {
    const current = s.tasks[taskId] ?? emptyStage()
    return { tasks: { ...s.tasks, [taskId]: { ...current, ...patch(current) } } }
  })
}

export const useTaskStage = (taskId: ID): TaskStage => useStage((s) => s.tasks[taskId]) ?? EMPTY
const EMPTY = emptyStage()

/* ───────── Prefs storage (best effort) ───────── */

function readPrefs(): Record<ID, StagePrefs> {
  try {
    const raw = localStorage.getItem(PREFS_KEY)
    return raw ? (JSON.parse(raw) as Record<ID, StagePrefs>) : {}
  } catch {
    return {}
  }
}

function writePrefs(prefs: Record<ID, StagePrefs>): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs))
  } catch {
    // Private windows and full storage: the Stage just forgets its layout.
  }
}

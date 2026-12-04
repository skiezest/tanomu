import type { DelegateConversation, DelegateMessage, ID, Project, Settings, Task } from './types'

/**
 * The menu bar Delegate: a small panel under Scop's icon in the Mac's menu bar that shows
 * only the Delegate. The main window owns the workspace (it saves it, applies agent events
 * and answers the Delegate's tool calls); the panel is a mirror of it. The owner sends the
 * panel what it shows as a PanelSnapshot, then PanelPatches as things change, and the panel
 * sends back the names of things to do (send this message, allow that permission), which
 * the owner carries out. The panel never writes the workspace itself.
 */
export interface PanelSnapshot {
  projects: Project[]
  tasks: Task[]
  delegate: DelegateMessage[]
  delegateHistory: DelegateConversation[]
  settings: Settings
  activeProjectId: ID
  /** Each project's Delegate turn in flight and its live one-liner, by project id. */
  turns: Record<ID, { turnId?: ID; activity?: string }>
  /** Changes of the Delegate's that can still be undone, and those waiting to be confirmed (they live in the owner's memory). */
  undoable: ID[]
  confirmable: ID[]
}

type Plain = Omit<PanelSnapshot, 'tasks'>

/** What changed since the last patch. A `full` one starts over and carries everything. */
export interface PanelPatch {
  /** Counts up by one from a full patch, so the panel can tell when it missed one. */
  seq: number
  full?: true
  /** The parts that changed, whole. */
  set?: Partial<Plain>
  /** Tasks are most of the workspace and change one at a time while agents work: only those that changed travel. */
  tasks?: { order: ID[]; changed: Task[] }
}

const PLAIN_KEYS = ['projects', 'delegate', 'delegateHistory', 'settings', 'activeProjectId', 'turns', 'undoable', 'confirmable'] as const satisfies (keyof Plain)[]

const sameList = (a: readonly unknown[], b: readonly unknown[]) => a.length === b.length && a.every((value, index) => value === b[index])

const same = (a: unknown, b: unknown) =>
  a === b ||
  (Array.isArray(a) && Array.isArray(b) && sameList(a, b)) ||
  // The turns may be rebuilt for a snapshot: compare what they say.
  (!!a && !!b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && JSON.stringify(a) === JSON.stringify(b))

/**
 * The patch that takes the panel from `previous` to `next`, or undefined when nothing it shows
 * changed. The store replaces what it changes and keeps the rest, so "changed" is "not the same object".
 */
export function diffSnapshot(previous: PanelSnapshot | undefined, next: PanelSnapshot, seq: number): PanelPatch | undefined {
  if (!previous) {
    const { tasks, ...set } = next
    return { seq, full: true, set, tasks: { order: tasks.map((t) => t.id), changed: tasks } }
  }
  const set: Record<string, unknown> = {}
  for (const key of PLAIN_KEYS) if (!same(previous[key], next[key])) set[key] = next[key]

  let tasks: PanelPatch['tasks']
  if (previous.tasks !== next.tasks) {
    const before = new Map(previous.tasks.map((task) => [task.id, task]))
    const changed = next.tasks.filter((task) => before.get(task.id) !== task)
    const order = next.tasks.map((task) => task.id)
    if (changed.length || !sameList(order, previous.tasks.map((task) => task.id))) tasks = { order, changed }
  }

  if (!tasks && Object.keys(set).length === 0) return undefined
  return { seq, ...(Object.keys(set).length > 0 && { set: set as Partial<Plain> }), ...(tasks && { tasks }) }
}

/**
 * The snapshot after a patch. 'resync' when the patch doesn't follow the last one applied
 * (one was missed, or the owner started over): the panel then asks for a full one.
 */
export function applyPatch(current: { snapshot: PanelSnapshot; seq: number } | undefined, patch: PanelPatch): { snapshot: PanelSnapshot; seq: number } | 'resync' {
  if (patch.full) {
    if (!patch.set || !patch.tasks) return 'resync'
    return { seq: patch.seq, snapshot: { ...(patch.set as Plain), tasks: patch.tasks.changed } }
  }
  if (!current || patch.seq !== current.seq + 1) return 'resync'
  let { tasks } = current.snapshot
  if (patch.tasks) {
    const known = new Map(tasks.map((task) => [task.id, task]))
    for (const task of patch.tasks.changed) known.set(task.id, task)
    const next = patch.tasks.order.map((id) => known.get(id))
    if (next.some((task) => !task)) return 'resync'
    tasks = next as Task[]
  }
  return { seq: patch.seq, snapshot: { ...current.snapshot, ...patch.set, tasks } }
}

/** Something the panel asks the owner to do: the name of an owned action (renderer state/owner.ts) and its arguments. */
export interface PanelCall {
  id: number
  name: string
  args: unknown[]
}

export type PanelCallResult = { ok: true; value: unknown } | { ok: false; error: string }

/**
 * The only parts of the bridge the panel's page may call besides `panel` itself: attaching a
 * file to a message and reading a pasted link. Everything that writes the workspace or drives
 * an agent goes to the owner by name instead.
 */
export const PANEL_BRIDGE_CHANNELS: readonly string[] = ['files:attach', 'links:resolve', 'links:status']

export const PANEL_SIZE = { width: 380, height: 560 }

interface Box {
  x: number
  y: number
  width: number
  height: number
}

/** Where the panel goes: centred under the menu bar icon, a small gap below it, and kept on the icon's screen. */
export function panelPosition(icon: Box, screen: Box, size = PANEL_SIZE, gap = 6, margin = 8): { x: number; y: number } {
  const centred = Math.round(icon.x + icon.width / 2 - size.width / 2)
  const x = Math.max(screen.x + margin, Math.min(centred, screen.x + screen.width - size.width - margin))
  const y = Math.max(screen.y, Math.round(icon.y + icon.height + gap))
  return { x, y }
}

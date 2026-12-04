import type { ID, Project, Status, StatusCategory, Task, ThreadEntry, Workspace } from '@shared/types'

/**
 * Load-time upgrades of saved workspaces. Pure, so they can be tested without a store.
 */

/** The board every project got before columns were sorted by whose move it is. */
const LEGACY_STATUSES: readonly [string, StatusCategory][] = [
  ['Backlog', 'backlog'],
  ['Todo', 'todo'],
  ['In Progress', 'active'],
  ['Needs Input', 'input'],
  ['In Review', 'review'],
  ['Done', 'done'],
  ['Canceled', 'canceled'],
]

/** New names for the legacy statuses, by category. Todo has none: its tasks join the Inbox. */
const RENAMED: Partial<Record<StatusCategory, string>> = {
  backlog: 'Inbox',
  active: 'Working',
  input: 'Needs you',
  review: 'Review',
}

const signature = (statuses: readonly { name: string; category: StatusCategory }[]) =>
  statuses
    .map((s) => `${s.category}:${s.name}`)
    .sort()
    .join('|')

const LEGACY_SIGNATURE = signature(LEGACY_STATUSES.map(([name, category]) => ({ name, category })))

/** Whether a project still has the untouched legacy board (same names and categories, in any order). */
export const hasLegacyBoard = (project: Project) => signature(project.statuses) === LEGACY_SIGNATURE

/**
 * Moves projects on the legacy default board to the "whose move" board: statuses
 * are renamed in place (ids, colours and order kept), Todo goes away and its tasks
 * land in the Inbox. Customised boards are left exactly as they are.
 */
export function migrateBoards(workspace: Workspace): Workspace {
  const moves = new Map<ID, { from: ID; to: ID }>()
  const projects = workspace.projects.map((project) => {
    if (!hasLegacyBoard(project)) return project
    const todo = project.statuses.find((s) => s.category === 'todo')!
    const inbox = project.statuses.find((s) => s.category === 'backlog')!
    moves.set(project.id, { from: todo.id, to: inbox.id })
    return { ...project, statuses: project.statuses.filter((s) => s.id !== todo.id).map(rename) }
  })
  if (moves.size === 0) return workspace

  const tasks = workspace.tasks.map((task) => {
    const move = moves.get(task.projectId)
    return move ? retarget(task, move.from, move.to) : task
  })
  return { ...workspace, projects, tasks }
}

const rename = (status: Status): Status => {
  const name = RENAMED[status.category]
  return name ? { ...status, name } : status
}

/** A status move with its ends swapped; a move that now goes nowhere (Backlog → Todo) is dropped. */
function retargetEntry(entry: ThreadEntry, swap: (id: ID) => ID): ThreadEntry[] {
  if (entry.kind !== 'status') return [entry]
  const moved = { ...entry, from: swap(entry.from), to: swap(entry.to) }
  return moved.from === moved.to ? [] : [moved]
}

/** Points a task, and the status moves in its thread, at `to` instead of `from`. */
function retarget(task: Task, from: ID, to: ID): Task {
  const swap = (id: ID) => (id === from ? to : id)
  const touchesThread = task.thread.some((e) => e.kind === 'status' && (e.from === from || e.to === from))
  if (task.statusId !== from && !touchesThread) return task
  return {
    ...task,
    statusId: swap(task.statusId),
    thread: touchesThread ? task.thread.flatMap((e) => retargetEntry(e, swap)) : task.thread,
  }
}

/**
 * Scop's own project (SCP, in a checkout named scop) skips review while Scop is a proof of concept,
 * on Alex's word: "no need for prs for scp … go right ahead and merge it etc. no need for my review"
 * (SCP-32). Switched on once, for the project already set to merge branches on approve; a choice
 * made since (the switch stores `false` when turned off) is kept.
 */
export function scopSkipsReview(workspace: Workspace): Workspace {
  let changed = false
  const projects = workspace.projects.map((project) => {
    const setting = project.onApprove
    const isScop = project.key === 'SCP' && /(^|\/)scop\/?$/.test(project.repoPath ?? '')
    if (!isScop || setting?.action !== 'merge-branch' || setting.skipReview !== undefined) return project
    changed = true
    return { ...project, onApprove: { ...setting, skipReview: true } }
  })
  return changed ? { ...workspace, projects } : workspace
}

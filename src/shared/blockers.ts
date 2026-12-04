import { approveSettingOf, isOwnPr } from './approval'
import type { ID, Project, Task } from './types'

/**
 * "Blocked by" links. When the Delegate splits an ask into tasks that build on
 * each other (the API, then the screen that calls it), the later task names the
 * earlier ones in `blockedBy`. Scop holds it in the Inbox instead of starting it,
 * and starts it once every one of them is merged, so its worktree begins from a
 * base that has their changes.
 *
 * Merged means the blocker's own pull request merged, or the blocker reached Done
 * with nothing of its own left open: approving merged its branch or PR, or there
 * was no PR to wait for. While Scop doesn't watch pull requests (Settings › PR
 * reviews is off) it can't see one merge, so Done is enough. A canceled blocker
 * never merges: the task stays held, for you to start or unlink.
 */

/** What links are read against. */
export interface LinkBoard {
  tasks: readonly Task[]
  projects: readonly Project[]
  /** Scop watches pull requests, so it will see an open one merge. */
  watchingPrs: boolean
}

/** One task another waits on, and where it stands. */
export interface Blocker {
  task: Task
  project: Project
  key: string
  merged: boolean
  /** Why it still holds the task, in a few words ("Review", "PR #12 open", "Canceled"); empty once merged. */
  waitingOn: string
}

export const keyOf = (project: Pick<Project, 'key'>, task: Pick<Task, 'number'>) => `${project.key}-${task.number}`

/** Whether a blocker's work is in, and if not, what it is waiting on. */
export function mergeState(task: Task, project: Project, watchingPrs: boolean): Pick<Blocker, 'merged' | 'waitingOn'> {
  const merged = { merged: true, waitingOn: '' }
  const pr = task.pr && isOwnPr(task.pr, task.workspace.worktree) ? task.pr : undefined
  if (pr?.state === 'MERGED') return merged
  const status = project.statuses.find((s) => s.id === task.statusId)
  if (status?.category !== 'done') return { merged: false, waitingOn: status?.name ?? 'No status' }
  // Approving merged it on its way to Done.
  const action = approveSettingOf(project).action
  if (action === 'merge-branch' || action === 'merge-pr') return merged
  if (pr?.state === 'CLOSED') return { merged: false, waitingOn: `PR #${pr.number} closed` }
  if (pr?.state === 'OPEN' && watchingPrs) return { merged: false, waitingOn: `PR #${pr.number} open` }
  return merged
}

/** The task's blockers, in the order they were linked. Deleted ones are skipped. */
export function blockersOf(task: Pick<Task, 'blockedBy'>, board: LinkBoard): Blocker[] {
  return (task.blockedBy ?? []).flatMap((id) => {
    const blocker = board.tasks.find((t) => t.id === id)
    const project = blocker && board.projects.find((p) => p.id === blocker.projectId)
    if (!blocker || !project) return []
    return [{ task: blocker, project, key: keyOf(project, blocker), ...mergeState(blocker, project, board.watchingPrs) }]
  })
}

/** The blockers still holding the task. */
export const openBlockers = (task: Pick<Task, 'blockedBy'>, board: LinkBoard): Blocker[] => blockersOf(task, board).filter((b) => !b.merged)

/** Tasks that wait on this one. */
export const dependentsOf = (taskId: ID, tasks: readonly Task[]): Task[] => tasks.filter((t) => t.blockedBy?.includes(taskId))

/** Linking `taskId` to these blockers would close a loop: one of them already waits on it, directly or through others. */
export function makesCycle(taskId: ID, blockerIds: readonly ID[], tasks: readonly Pick<Task, 'id' | 'blockedBy'>[]): boolean {
  const byId = new Map(tasks.map((t) => [t.id, t]))
  const seen = new Set<ID>()
  const stack = [...blockerIds]
  while (stack.length) {
    const id = stack.pop()!
    if (id === taskId) return true
    if (seen.has(id)) continue
    seen.add(id)
    stack.push(...(byId.get(id)?.blockedBy ?? []))
  }
  return false
}

/** Held tasks with nothing left to wait for: Scop starts these. One you moved to Done or Canceled meanwhile stays put. */
export function releasable(board: LinkBoard): Task[] {
  return board.tasks.filter((task) => {
    if (!task.startWhenUnblocked || openBlockers(task, board).length) return false
    const category = board.projects.find((p) => p.id === task.projectId)?.statuses.find((s) => s.id === task.statusId)?.category
    return category !== 'done' && category !== 'canceled'
  })
}

/** "SCP-12", "SCP-12 and SCP-13", "SCP-12, SCP-13 and SCP-15". */
export function listKeys(keys: readonly string[]): string {
  return keys.length < 2 ? (keys[0] ?? '') : `${keys.slice(0, -1).join(', ')} and ${keys.at(-1)}`
}

/** What the task's agent is told about the work it builds on, as part of its brief. */
export function blockersBrief(task: Task, board: LinkBoard): string | undefined {
  const blockers = blockersOf(task, board)
  if (!blockers.length) return undefined
  const base = task.workspace.worktree?.base ?? blockers.find((b) => b.task.workspace.worktree)?.task.workspace.worktree?.base
  const onto = base ? `\`${base}\`` : 'the base branch'
  const lines = blockers.map((b) => `- ${b.key} “${b.task.title}”: ${b.merged ? 'merged' : `not merged yet (${b.waitingOn})`}`)
  const after = blockers.every((b) => b.merged)
    ? `Their changes are on ${onto}. If your branch doesn’t have them yet, bring it up to date with ${onto} first (fetch it when they were merged on GitHub).`
    : 'The user started this task before all of them were merged, so some of their changes may not be on your branch. Build on what is there, and say in your report what still depends on them.'
  return ['## Builds on', 'This task builds on the work of other tasks:', ...lines, '', after].join('\n')
}

/**
 * Drops links to tasks that were just deleted. A deleted blocker never merges, but
 * that is no reason to start the task either: one held only by it stops being held.
 * `tasks` are the ones left; `deleted` gives each removed task's key, for the note.
 */
export function unlinkDeleted(board: LinkBoard, deleted: ReadonlyMap<ID, string>, note: (text: string) => Task['thread'][number]): Task[] {
  return board.tasks.map((task) => {
    const gone = (task.blockedBy ?? []).filter((id) => deleted.has(id))
    if (!gone.length) return task
    const blockedBy = task.blockedBy!.filter((id) => !deleted.has(id))
    const keys = listKeys(gone.map((id) => deleted.get(id)!))
    const stillHeld = task.startWhenUnblocked && openBlockers({ blockedBy }, board).length > 0
    const text = task.startWhenUnblocked && !stillHeld
      ? `${keys} ${gone.length === 1 ? 'was' : 'were'} deleted, so this task no longer waits. Start it when you’re ready.`
      : `${keys} ${gone.length === 1 ? 'was' : 'were'} deleted, so this task no longer waits on ${gone.length === 1 ? 'it' : 'them'}.`
    return {
      ...task,
      blockedBy: blockedBy.length ? blockedBy : undefined,
      startWhenUnblocked: stillHeld ? true : undefined,
      thread: [...task.thread, note(text)],
    }
  })
}

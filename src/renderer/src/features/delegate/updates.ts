import type { DelegateUpdateMode, TaskUpdate, TaskUpdateKind } from '@shared/delegate-updates'
import type { DelegateMessage, ID, Project, Task, ThreadEntry } from '@shared/types'
import { finishedWithoutReview } from '@shared/approval'
import { questionOf } from '../board/question'
import { reviewSummary } from './inbox-items'

/**
 * What tasks did that the Delegate should tell the user about on its own. Each
 * task has a milestone: where it stands from the user's side (asked something,
 * wants an OK, ready for review, failed, done) plus what identifies that moment
 * (the question, the request, the run). A task reaching a new milestone is an
 * update; one that only went back to work is not. Pure.
 */

/** Milestone signatures by task id; a task that is just working has none. */
export type Milestones = ReadonlyMap<ID, string>

/** How much of an agent's message travels with an update; the Delegate can read the task for more. */
const DETAIL_CHARS = 600

interface Milestone {
  kind: TaskUpdateKind
  /** Changes when the same kind of moment happens again (a second question, a new run in review). */
  signature: string
  detail?: string
}

const busy = (task: Task) => task.agent.state === 'running' || task.agent.state === 'queued'

function milestoneOf(task: Task, category: string | undefined): Milestone | undefined {
  const request = task.agent.permission
  if (request) return { kind: 'permission', signature: `permission:${request.id}`, detail: request.summary }
  if (category === 'input') {
    const question = questionOf(task)
    return question && { kind: 'question', signature: `question:${question.entryId}`, detail: question.text }
  }
  if (busy(task)) return undefined
  if (category === 'review') return { kind: 'review', signature: `review:${task.agent.runId ?? task.statusId}`, detail: reviewSummary(task) }
  if (task.agent.state === 'error') return { kind: 'failed', signature: `failed:${task.agent.runId ?? ''}`, detail: failure(task) }
  // A task its project finished without review says what that did ("Merged `b` into `main`"), for the Delegate's one sentence.
  if (category === 'done') return { kind: 'done', signature: 'done', detail: finishedWithoutReview(task) }
  return undefined
}

/** What the run ended on: the last warning in the thread, else the agent's last words. */
function failure(task: Task): string | undefined {
  const event = task.thread.findLast((e): e is Extract<ThreadEntry, { kind: 'event' }> => e.kind === 'event' && e.tone === 'danger')
  return event?.text ?? reviewSummary(task)
}

/** Every task's milestone now, with no updates: for a workspace that just loaded. */
export function currentMilestones(tasks: readonly Task[], projects: readonly Project[]): Map<ID, string> {
  return detectUpdates(new Map(), tasks, projects, () => false).milestones
}

/**
 * The updates since `previous`, for the tasks `follows` picks, and every task's milestone now.
 * A task reaching Done is only news when it got there straight from working: after a review,
 * it was the user who moved it.
 */
export function detectUpdates(
  previous: Milestones,
  tasks: readonly Task[],
  projects: readonly Project[],
  follows: (task: Task) => boolean,
): { updates: TaskUpdate[]; milestones: Map<ID, string> } {
  const categoryOf = new Map(projects.flatMap((p) => p.statuses.map((s) => [s.id, s.category] as const)))
  const keyOf = new Map(projects.map((p) => [p.id, p.key]))
  const milestones = new Map<ID, string>()
  const updates: TaskUpdate[] = []
  for (const task of tasks) {
    const milestone = milestoneOf(task, categoryOf.get(task.statusId))
    if (!milestone) continue
    milestones.set(task.id, milestone.signature)
    const before = previous.get(task.id)
    if (before === milestone.signature) continue
    if (milestone.kind === 'done' && before !== undefined) continue
    if (!follows(task)) continue
    updates.push({
      taskId: task.id,
      key: `${keyOf.get(task.projectId) ?? '?'}-${task.number}`,
      title: task.title,
      kind: milestone.kind,
      ...(milestone.detail?.trim() && { detail: clip(milestone.detail.trim()) }),
    })
  }
  return { updates, milestones }
}

/**
 * The tasks the Delegate reports on. "mine": every task it filed, acted on or was asked to
 * follow, in any project's conversation, current or earlier (they're its ticket cards).
 */
export function followedTasks(mode: DelegateUpdateMode, conversations: readonly (readonly DelegateMessage[])[]): (task: Task) => boolean {
  if (mode === 'off') return () => false
  if (mode === 'all') return () => true
  const ids = new Set(conversations.flatMap((messages) => messages.flatMap((m) => m.taskRefs ?? [])))
  return (task) => ids.has(task.id)
}

/** Updates by the project their task belongs to: each project's Delegate tells only its own. */
export function updatesByProject(updates: readonly TaskUpdate[], tasks: readonly Pick<Task, 'id' | 'projectId'>[]): Map<ID, TaskUpdate[]> {
  const projectOf = new Map(tasks.map((t) => [t.id, t.projectId]))
  const out = new Map<ID, TaskUpdate[]>()
  for (const update of updates) {
    const projectId = projectOf.get(update.taskId)
    if (projectId) out.set(projectId, [...(out.get(projectId) ?? []), update])
  }
  return out
}

/**
 * Adds new updates to the ones still waiting to be told, keeping only the latest per task:
 * a task that asked something and then finished is told as finished.
 */
export function mergeUpdates(waiting: readonly TaskUpdate[], next: readonly TaskUpdate[]): TaskUpdate[] {
  const fresh = new Set(next.map((u) => u.taskId))
  return [...waiting.filter((u) => !fresh.has(u.taskId)), ...next]
}

function clip(text: string): string {
  return text.length > DETAIL_CHARS ? `${text.slice(0, DETAIL_CHARS).trimEnd()}…` : text
}

/** The updates still true now: a question answered on the card before the Delegate spoke is no news. */
export function stillStanding(updates: readonly TaskUpdate[], milestones: Milestones): TaskUpdate[] {
  return updates.filter((u) => milestones.get(u.taskId)?.split(':')[0] === u.kind)
}

import { BOARD_ENABLED } from '@shared/product'
import type { ID, ISODate, PermissionRequest, Project, QuestionChoices, Task, ThreadEntry } from '@shared/types'
import { questionOf } from '../board/question'

/**
 * The Delegate's inbox: everything waiting on the user in the projects given
 * (each project's Delegate shows its own). A
 * permission (the agent is paused until you allow a step), a question (the task
 * is in a "Needs you" status) or a review (finished work in Review). Read straight from the tasks, so answering on the card, in the
 * ticket or here settles it everywhere at once. Pure.
 */

export type InboxItem =
  | { kind: 'permission'; taskId: ID; projectId: ID; request: PermissionRequest; text: string; since: ISODate }
  | { kind: 'question'; taskId: ID; projectId: ID; entryId: ID; text: string; choices?: QuestionChoices; since: ISODate }
  | { kind: 'review'; taskId: ID; projectId: ID; summary?: string; since: ISODate }

/**
 * Permissions first (an agent is paused mid-step on each), then questions, then reviews;
 * each oldest first, so nothing waits forever.
 */
export function inboxItems(tasks: Task[], projects: Project[]): InboxItem[] {
  const categoryOf = new Map(projects.flatMap((p) => p.statuses.map((s) => [s.id, s.category] as const)))
  const permissions: InboxItem[] = []
  const questions: InboxItem[] = []
  const reviews: InboxItem[] = []
  for (const task of tasks) {
    const category = categoryOf.get(task.statusId)
    if (!category) continue
    const request = task.agent.permission
    if (request) {
      const question = questionOf(task)
      permissions.push({ kind: 'permission', taskId: task.id, projectId: task.projectId, request, text: question?.text ?? request.summary, since: question ? entryTime(task, question.entryId) : task.updatedAt })
    } else if (category === 'input') {
      const question = questionOf(task)
      if (question) questions.push({ kind: 'question', taskId: task.id, projectId: task.projectId, entryId: question.entryId, text: question.text, ...(question.choices && { choices: question.choices }), since: entryTime(task, question.entryId) })
    } else if (category === 'review' && !agentBusy(task)) {
      reviews.push({ kind: 'review', taskId: task.id, projectId: task.projectId, summary: reviewSummary(task), since: arrivedAt(task) })
    }
  }
  const oldestFirst = (a: InboxItem, b: InboxItem) => a.since.localeCompare(b.since)
  return [...permissions.sort(oldestFirst), ...questions.sort(oldestFirst), ...reviews.sort(oldestFirst)]
}

/** The item at `index` moved by `delta`, kept inside the list. */
export function step(index: number, delta: number, length: number): number {
  if (length === 0) return 0
  return Math.min(length - 1, Math.max(0, index + delta))
}

/** After the list changes, stay on the same task if it's still there, else the same place. */
export function keepPlace(previous: InboxItem[], next: InboxItem[], index: number): number {
  const current = previous[index]
  const same = current ? next.findIndex((item) => item.taskId === current.taskId && item.kind === current.kind) : -1
  return same >= 0 ? same : step(index, 0, next.length)
}

/** What the agent said when it handed the work over: its last message. */
export function reviewSummary(task: Pick<Task, 'thread'>): string | undefined {
  const last = task.thread.findLast((e): e is Extract<ThreadEntry, { kind: 'message' }> => e.kind === 'message' && e.author === 'agent')
  return last?.text
}

const agentBusy = (task: Task) => task.agent.state === 'running' || task.agent.state === 'queued'

function entryTime(task: Task, entryId: ID): ISODate {
  return task.thread.find((e) => e.id === entryId)?.createdAt ?? task.updatedAt
}

/** When the task entered its current status. */
function arrivedAt(task: Task): ISODate {
  const moved = task.thread.findLast((e) => e.kind === 'status' && e.to === task.statusId)
  return moved?.createdAt ?? task.updatedAt
}

/** What waits on the user now: nothing while the board is off (shared/product), since only tasks ask, even ones left from before. */
export const waitingItems = (tasks: Task[], projects: Project[]): InboxItem[] => (BOARD_ENABLED ? inboxItems(tasks, projects) : [])

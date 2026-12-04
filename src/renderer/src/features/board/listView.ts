import type { AgentPhase, ID, Project, StatusCategory, Task, TaskLayout } from '@shared/types'
import { cardAgentRows } from './cardAgents'

/**
 * The board's list layout, Linear's way: one dense row per task, grouped by
 * status in the board's column order, each group folding shut on its header.
 * Pure: what the list shows and in what order, so the keyboard and the rows agree.
 */

/** How the project's board shows its tasks. A new project starts on the kanban board. */
export const layoutOf = (project: Pick<Project, 'taskLayout'> | undefined): TaskLayout => project?.taskLayout ?? 'board'

export const otherLayout = (layout: TaskLayout): TaskLayout => (layout === 'board' ? 'list' : 'board')

export const isCollapsed = (project: Pick<Project, 'collapsedGroups'>, statusId: ID) => !!project.collapsedGroups?.includes(statusId)

/** The folded groups after opening or folding one. */
export function toggleGroup(collapsed: readonly ID[] | undefined, statusId: ID): ID[] {
  const ids = collapsed ?? []
  return ids.includes(statusId) ? ids.filter((id) => id !== statusId) : [...ids, statusId]
}

/** The rows a group shows: none while folded, except a row being dragged through it, which keeps its place. */
export function visibleRows(ids: readonly ID[], collapsed: boolean, dragging?: ID): ID[] {
  if (!collapsed) return [...ids]
  return dragging && ids.includes(dragging) ? [dragging] : []
}

/**
 * The rows top to bottom, as one column for the board's keyboard (j/k, ↑/↓): each open
 * group's rows in order, folded groups skipped.
 */
export function listOrder(columns: Readonly<Record<ID, readonly ID[]>>, statusIds: readonly ID[], collapsed: readonly ID[] | undefined): ID[] {
  return statusIds.flatMap((id) => (collapsed?.includes(id) ? [] : (columns[id] ?? [])))
}

/** What a row's activity cell says about the agent, in the order the card picks its foot. */
export type RowActivity =
  | { kind: 'moving'; text: string }
  | { kind: 'question'; text: string; answers: number }
  | { kind: 'ready'; text: string }
  | { kind: 'blocked'; text: string }
  | { kind: 'queued'; text: string }
  | { kind: 'working'; text: string; phase: AgentPhase; helpers: number }
  | { kind: 'failed'; text: string }
  | { kind: 'none' }

export interface RowFacts {
  category: StatusCategory | undefined
  /** The status the task already belongs in while its row waits under the pointer. */
  movingTo?: string
  /** The open question's prompt and how many suggested answers it has. */
  question?: { text: string; answers: number }
  /** Keys of the unfinished tasks it waits on ("SCP-12, SCP-14"). */
  blockedBy?: string
  phase: AgentPhase
  now: number
}

/** One line for the row: the same story the card's foot tells, cut to fit a row. */
export function rowActivity(task: Task, facts: RowFacts): RowActivity {
  const busy = task.agent.state === 'running' || task.agent.state === 'queued'
  const settled = facts.category === 'done' || facts.category === 'canceled'
  if (facts.movingTo) return { kind: 'moving', text: facts.movingTo }
  if (facts.question) return { kind: 'question', text: oneLine(facts.question.text), answers: facts.question.answers }
  if (facts.category === 'review' && !busy) return { kind: 'ready', text: 'Ready' }
  if (facts.blockedBy && !busy && !settled) return { kind: 'blocked', text: `Blocked by ${facts.blockedBy}` }
  if (task.agent.state === 'queued') return { kind: 'queued', text: 'Queued' }
  if (busy) {
    const [lead, ...helpers] = cardAgentRows(task, facts.now)
    return { kind: 'working', text: lead.line, phase: facts.phase, helpers: helpers.filter((h) => h.state === 'running').length }
  }
  if (task.agent.state === 'error' && !settled) return { kind: 'failed', text: 'Agent failed' }
  return { kind: 'none' }
}

/** The first line of markdown, without its markup, for a one-line cell. */
export function oneLine(text: string): string {
  const line = text.trim().split('\n').find((l) => l.trim()) ?? ''
  return line
    .replace(/^\s*(#+|[-*>]|\d+[.)])\s+/, '')
    .replace(/[*_`]+/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .trim()
}

/**
 * Where focus goes when the focused row's group folds: the first row of the next open group,
 * else the last row of an open group above it, else nowhere.
 */
export function focusAfterFolding(columns: Readonly<Record<ID, readonly ID[]>>, statusIds: readonly ID[], collapsed: readonly ID[] | undefined, statusId: ID): ID | undefined {
  const folded = new Set([...(collapsed ?? []), statusId])
  const at = statusIds.indexOf(statusId)
  const open = (id: ID) => (folded.has(id) ? [] : (columns[id] ?? []))
  const below = statusIds.slice(at + 1).flatMap(open)
  if (below.length) return below[0]
  return statusIds.slice(0, Math.max(0, at)).flatMap(open).at(-1)
}

/** The status group a task's row sits in, from the list's columns. */
export const groupOf = (columns: Readonly<Record<ID, readonly ID[]>>, taskId: ID): ID | undefined =>
  Object.keys(columns).find((id) => columns[id].includes(taskId))

import { BookMarked, Code2, Globe, Monitor, Smartphone, type Icon } from '@/ds/icons'
import type { AccentName, ID, Priority, Project, Status, StatusCategory, Task, TaskKind } from '@shared/types'
import { startingStatus } from '@/state/defaults'
import { parseQuestion, questionOf, type ParsedQuestion, type Question } from './question'
import { PriorityIcon, StatusIcon, accent, priorityLabels, type MenuItem } from '@/ds'

/* ───────── Task kinds ───────── */

export const kindMeta: Record<TaskKind, { label: string; icon: Icon; hint: string }> = {
  code: { label: 'Code', icon: Code2, hint: 'Works in a repository' },
  ios: { label: 'iOS app', icon: Smartphone, hint: 'Builds and drives a simulator' },
  computer: { label: 'Computer use', icon: Monitor, hint: 'Operates apps on this Mac' },
  research: { label: 'Research', icon: Globe, hint: 'Reads, searches and writes' },
}

export const taskKinds = Object.keys(kindMeta) as TaskKind[]

export function KindIcon({ kind, size = 14, className }: { kind: TaskKind; size?: number; className?: string }) {
  const Icon = kindMeta[kind].icon
  return <Icon size={size} className={className} aria-label={kindMeta[kind].label} />
}

export function LabelDot({ color, size = 8 }: { color: AccentName; size?: number }) {
  return <span aria-hidden style={{ width: size, height: size, borderRadius: '50%', background: accent(color), flex: 'none' }} />
}

/* ───────── Menu items for every task property ───────── */

export const statusItems = (project: Project): MenuItem[] =>
  project.statuses.map((status, i) => ({
    value: status.id,
    label: status.name,
    icon: <StatusIcon category={status.category} color={status.color} />,
    key: i < 9 ? String(i + 1) : undefined,
  }))

const priorityOrder: Priority[] = [0, 1, 2, 3, 4]

export const priorityItems: MenuItem[] = priorityOrder.map((priority) => ({
  value: String(priority),
  label: priorityLabels[priority],
  icon: <PriorityIcon priority={priority} />,
  key: String(priority),
}))

export const labelItems = (project: Project): MenuItem[] =>
  project.labels.map((label) => ({ value: label.id, label: label.name, icon: <LabelDot color={label.color} /> }))

export const kindItems: MenuItem<TaskKind>[] = taskKinds.map((kind, i) => ({
  value: kind,
  label: kindMeta[kind].label,
  icon: <KindIcon kind={kind} />,
  key: String(i + 1),
}))

export const mapItems = (project: Project): MenuItem[] =>
  project.maps.map((map) => ({
    value: map.id,
    label: map.name,
    icon: <BookMarked />,
    hint: map.kind === 'skills' ? 'Skills' : undefined,
  }))

export const toggleId = (ids: ID[], id: ID) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id])

/* ───────── Lookups ───────── */

export const statusById = (project: Project, id: ID): Status | undefined => project.statuses.find((s) => s.id === id)

/** Where a new task lands: the Inbox. */
export const defaultStatus = (project: Project): Status => startingStatus(project)

/** The first status of a category on this board. */
export const statusOfCategory = (project: Project, category: StatusCategory): Status | undefined =>
  project.statuses.find((s) => s.category === category)

/** Whose move it is in a column: shown as a quiet label above the board's columns. */
export type Owner = 'You' | 'Agents' | 'Done'

export const ownerOf = (category: StatusCategory): Owner =>
  category === 'active' || category === 'todo' ? 'Agents' : category === 'done' || category === 'canceled' ? 'Done' : 'You'

/** Tasks in board order: by column, then by rank within the column. */
export function boardOrder(project: Project, tasks: Task[]): Task[] {
  const column = new Map(project.statuses.map((s, i) => [s.id, i]))
  return tasks
    .filter((t) => t.projectId === project.id)
    .sort((a, b) => (column.get(a.statusId) ?? 0) - (column.get(b.statusId) ?? 0) || a.rank - b.rank)
}

export const isAgentBusy = (task: Task) => task.agent.state === 'running' || task.agent.state === 'queued'

/** The agent is blocked on the user: either it said so, or the card sits in an "input" status. */
export const needsInput = (task: Task, project: Project) =>
  task.agent.state === 'waiting' || statusById(project, task.statusId)?.category === 'input'

/** Where a task stands for the project switcher's counts: waiting on you comes first, since it blocks the work. */
export const attentionOf = (task: Task, project: Project): 'waiting' | 'working' | undefined =>
  needsInput(task, project) ? 'waiting' : isAgentBusy(task) ? 'working' : undefined

/** The question a task is waiting on the user for, while it is still unanswered. */
export function openQuestionOf(task: Task, project: Project): (Question & ParsedQuestion) | undefined {
  if (!needsInput(task, project)) return undefined
  const question = questionOf(task)
  return question && { ...question, ...parseQuestion(question.text, question.choices) }
}

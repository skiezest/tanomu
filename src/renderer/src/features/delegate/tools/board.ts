import type { DelegateToolCall, DelegateToolResult } from '@shared/bridge'
import type { Label, Status } from '@shared/types'
import { newId } from '@/state/ids'
import { useScop } from '@/state/store'
import { askToConfirm, recordChange } from '../changes'
import { fail, findProject, ok, unknownProject, type ToolContext } from './lookup'
import { findByName, lastOfCategory, moveTo, namesOf } from './validate'

type StatusArgs = Extract<DelegateToolCall, { tool: 'manage_status' }>['args']
type LabelArgs = Extract<DelegateToolCall, { tool: 'manage_label' }>['args']

/** Puts a project's statuses, labels and the tasks' references back the way they were. */
function snapshotBoard(projectId: string) {
  const { projects, tasks } = useScop.getState()
  const project = projects.find((p) => p.id === projectId)!
  const owned = new Map(tasks.filter((t) => t.projectId === projectId).map((t) => [t.id, { statusId: t.statusId, labelIds: t.labelIds }]))
  return () =>
    useScop.setState((s) => ({
      projects: s.projects.map((p) => (p.id === projectId ? { ...p, statuses: project.statuses, labels: project.labels } : p)),
      tasks: s.tasks.map((t) => (owned.has(t.id) ? { ...t, ...owned.get(t.id) } : t)),
    }))
}

/* ───────── Statuses ───────── */

export function manageStatus(args: StatusArgs, ctx: ToolContext): DelegateToolResult {
  const project = findProject(args.projectKey, ctx.projectId)
  if (!project) return unknownProject(args.projectKey)
  const store = useScop.getState()

  if (args.action === 'add') {
    if (findByName(project.statuses, args.name)?.name.toLowerCase() === args.name.trim().toLowerCase()) return fail(`${project.key} already has a status "${args.name}".`)
    const undo = snapshotBoard(project.id)
    const status: Omit<Status, 'id'> = {
      name: args.name.trim(),
      category: args.category ?? 'backlog',
      color: args.color ?? 'gray',
      ...(args.instructions?.trim() && { instructions: args.instructions.trim() }),
    }
    store.addStatus(project.id, status)
    if (args.position) reorder(project.id, args.name.trim(), args.position)
    recordChange(ctx.turnId, `${project.key} · added status ${status.name} (${status.category})`, undo)
    return ok(`Added the status ${status.name} to ${project.name}.`)
  }

  const status = findByName(project.statuses, args.name)
  if (!status) return fail(`${project.key} has no status "${args.name}". Statuses: ${namesOf(project.statuses)}.`)

  if (args.action === 'update') {
    const blocked = args.category && lastOfCategory(project.statuses, status.id, args.category)
    if (blocked) return fail(blocked)
    const patch: Partial<Status> = {
      ...(args.newName && { name: args.newName.trim() }),
      ...(args.category && { category: args.category }),
      ...(args.color && { color: args.color }),
      ...(args.instructions !== undefined && { instructions: args.instructions.trim() || undefined }),
    }
    const parts = [
      patch.name && `renamed ${patch.name}`,
      patch.category && `category ${patch.category}`,
      patch.color && `color ${patch.color}`,
      args.instructions !== undefined && (patch.instructions ? 'instructions set' : 'instructions cleared'),
      args.position && `position ${args.position}`,
    ].filter(Boolean)
    if (!parts.length) return ok('Nothing to change.')
    const undo = snapshotBoard(project.id)
    store.updateStatus(project.id, status.id, patch)
    if (args.position) reorder(project.id, patch.name ?? status.name, args.position)
    recordChange(ctx.turnId, `${project.key} · ${status.name}: ${parts.join(', ')}`, undo)
    return ok(`Updated the status ${status.name}: ${parts.join(', ')}.`)
  }

  const blocked = lastOfCategory(project.statuses, status.id)
  if (blocked) return fail(blocked)
  const target = args.moveTasksTo
    ? findByName(project.statuses.filter((s) => s.id !== status.id), args.moveTasksTo)
    : (project.statuses.find((s) => s.id !== status.id && s.category === status.category) ?? project.statuses.find((s) => s.id !== status.id))
  if (!target) return fail(`There is no status "${args.moveTasksTo}" to move its tasks to.`)
  const count = store.tasks.filter((t) => t.statusId === status.id).length
  askToConfirm(ctx.turnId, `Delete status ${status.name} in ${project.key}${count ? `, moving ${count} task${count === 1 ? '' : 's'} to ${target.name}` : ''}`, () => {
    const undo = snapshotBoard(project.id)
    useScop.getState().deleteStatus(project.id, status.id, target.id)
    return undo
  })
  return ok(`Waiting for the user to confirm deleting the status ${status.name} in Tanomu. Do not call this again.`)
}

function reorder(projectId: string, name: string, position: number) {
  const project = useScop.getState().projects.find((p) => p.id === projectId)!
  const status = project.statuses.find((s) => s.name === name)
  if (status) useScop.getState().reorderStatuses(projectId, moveTo(project.statuses, status, position).map((s) => s.id))
}

/* ───────── Labels ───────── */

export function manageLabel(args: LabelArgs, ctx: ToolContext): DelegateToolResult {
  const project = findProject(args.projectKey, ctx.projectId)
  if (!project) return unknownProject(args.projectKey)
  const setLabels = (labels: Label[]) => useScop.getState().updateProject(project.id, { labels })

  if (args.action === 'add') {
    if (project.labels.some((l) => l.name.toLowerCase() === args.name.trim().toLowerCase())) return fail(`${project.key} already has a label "${args.name}".`)
    const undo = snapshotBoard(project.id)
    setLabels([...project.labels, { id: newId(), name: args.name.trim(), color: args.color ?? 'gray' }])
    recordChange(ctx.turnId, `${project.key} · added label ${args.name.trim()}`, undo)
    return ok(`Added the label ${args.name.trim()} to ${project.name}.`)
  }

  const label = findByName(project.labels, args.name)
  if (!label) return fail(`${project.key} has no label "${args.name}". Labels: ${namesOf(project.labels)}.`)
  const undo = snapshotBoard(project.id)

  if (args.action === 'update') {
    const patch = { ...(args.newName && { name: args.newName.trim() }), ...(args.color && { color: args.color }) }
    if (!Object.keys(patch).length) return ok('Nothing to change.')
    setLabels(project.labels.map((l) => (l.id === label.id ? { ...l, ...patch } : l)))
    recordChange(ctx.turnId, `${project.key} · label ${label.name}${patch.name ? ` → ${patch.name}` : ''}${patch.color ? `, ${patch.color}` : ''}`, undo)
    return ok(`Updated the label ${label.name}.`)
  }

  // Deleting a label is cheap to undo, so it applies at once (with Undo) instead of asking.
  setLabels(project.labels.filter((l) => l.id !== label.id))
  useScop.setState((s) => ({ tasks: s.tasks.map((t) => (t.projectId === project.id && t.labelIds.includes(label.id) ? { ...t, labelIds: t.labelIds.filter((id) => id !== label.id) } : t)) }))
  recordChange(ctx.turnId, `${project.key} · deleted label ${label.name}`, undo)
  return ok(`Deleted the label ${label.name} from ${project.name}.`)
}


import type { DelegateToolCall, DelegateToolResult } from '@shared/bridge'
import { blockersOf, dependentsOf, keyOf, listKeys, openBlockers, type LinkBoard } from '@shared/blockers'
import { DEFAULT_EFFORT } from '@shared/effort'
import { delegateFallbackModel } from '@shared/lean-runs'
import type { Project, Task } from '@shared/types'
import { BOARD_ENABLED } from '@shared/product'
import { readMapFiles } from '@/features/maps'
import { priorityLabels } from '@/ds'
import { boardOrder, kindMeta, statusById } from '@/features/board/taskMeta'
import { linkBoardOf, taskKey, useScop } from '@/state/store'
import { inboxItems } from '../inbox-items'
import { fail, findTask, ok, unknownProject, type ToolContext } from './lookup'
import { availableCommands } from './navigation'
import { listSessions } from './sessions'
import { sameName } from './validate'

type Args = Extract<DelegateToolCall, { tool: 'get_state' }>['args']

/** How many tasks a listing returns, so the Delegate's context stays small. */
const MAX_LISTED = 40
const MAX_THREAD = 8
const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text)

/** A focused read of the workspace, written for the Delegate to skim. */
export async function getState(args: Args, ctx: ToolContext): Promise<DelegateToolResult> {
  const state = useScop.getState()
  const scope = args.projectKey ? state.projects.filter((p) => sameName(p.key, args.projectKey) || sameName(p.name, args.projectKey)) : state.projects
  if (!scope.length) return unknownProject(args.projectKey)

  switch (args.focus) {
    case 'sessions':
      return listSessions(args.projectKey, args.search, ctx.projectId)
    case 'board':
      return board(scope, args)
    case 'inbox': {
      const items = inboxItems(state.tasks, scope)
      if (!items.length) return ok('Nothing is waiting on the user.')
      return ok(
        items
          .map((item) => {
            const { project, task } = lookup(item.taskId)
            const key = taskKey(project, task)
            if (item.kind === 'permission') {
              const { request } = item
              const answers = (request.options ?? []).map((o) => o.label).join(' / ')
              return `- ${key} "${task.title}" is paused on a permission: ${request.tool} \`${clip(request.summary, 300)}\`${request.risk ? ` · risky: ${request.risk}` : ''} · answers: ${answers}${request.queued ? ` · ${request.queued} more queued` : ''}`
            }
            return item.kind === 'question' ? `- ${key} asks: ${clip(item.text, 400)}` : `- ${key} "${task.title}" is ready for review${item.summary ? `: ${clip(item.summary, 300)}` : ''}`
          })
          .join('\n'),
      )
    }
    case 'task': {
      const found = args.taskKey ? findTask(args.taskKey) : undefined
      return found ? ok(taskDetail(found.project, found.task)) : fail(`There is no task "${args.taskKey ?? ''}".`)
    }
    case 'projects':
      return ok(
        scope
          .map((p) => {
            const count = state.tasks.filter((t) => t.projectId === p.id).length
            const active = p.id === ctx.projectId ? ' (this conversation)' : ''
            return `- ${p.key}${active}: ${p.name} · color ${p.color} · ${p.repoPath ? `folder ${p.repoPath}` : 'no folder'} · ${count} tasks`
          })
          .join('\n'),
      )
    case 'settings': {
      const s = state.settings
      return ok(
        [
          `theme: ${s.theme}`,
          `provider: ${s.provider ?? 'claude'}`,
          `claudeModel: ${s.model || '(default)'}`,
          `delegateModel (yours): ${s.delegateModel || `${delegateFallbackModel(s.model)} (default)`}`,
          `codexModel: ${s.codexModel || '(default)'}`,
          `permissionMode: ${s.permissionMode}`,
          `effort: ${s.effort ?? `${DEFAULT_EFFORT} (default)`}`,
          `delegateEffort: ${s.delegateEffort ?? '(same as effort)'}`,
          `guide: ${s.guide?.dismissed ? 'hidden' : 'shown'}`,
        ].join('\n'),
      )
    }
    case 'maps': {
      const lines = await Promise.all(
        scope.flatMap((p) =>
          p.maps.map(async (map) => {
            // The map's own files: a skills map's skills, not every markdown file in its codebase.
            const files = await readMapFiles(map).catch(() => [])
            const linked = BOARD_ENABLED ? state.tasks.filter((t) => t.mapIds.includes(map.id)).map((t) => taskKey(p, t)) : []
            return `- ${p.key} · ${map.name} (${map.kind}${map.rootPath ? `, ${map.rootPath}` : ''}): ${files.map((f) => f.path).join(', ') || 'no notes'}${linked.length ? ` · linked to ${linked.join(', ')}` : ''}`
          }),
        ),
      )
      return ok(lines.join('\n') || 'No mind maps yet.')
    }
    case 'machines':
      return ok(state.devices.map((d) => `- ${d.name} (${d.kind}${d.isLocal ? ', this Mac' : ''}) · ${d.status}`).join('\n') || 'No machines.')
    case 'commands':
      return ok(availableCommands().map((c) => `- ${c.id}: ${c.title}`).join('\n'))
  }
}

function board(scope: Project[], args: Args): DelegateToolResult {
  const { tasks } = useScop.getState()
  const links = linkBoardOf(useScop.getState())
  const words = args.search?.toLowerCase().split(/\s+/).filter(Boolean) ?? []
  const lines = scope.flatMap((project) =>
    boardOrder(project, tasks)
      .filter((task) => !args.status || matchesStatus(project, task, args.status) || (sameName(args.status, 'blocked') && openBlockers(task, links).length > 0))
      .filter((task) => words.every((word) => searchText(project, task).includes(word)))
      .map((task) => taskLine(project, task, links)),
  )
  if (!lines.length) return ok('No tasks match.')
  const more = lines.length > MAX_LISTED ? `\n…and ${lines.length - MAX_LISTED} more.` : ''
  return ok(lines.slice(0, MAX_LISTED).join('\n') + more)
}

function matchesStatus(project: Project, task: Task, status: string): boolean {
  const current = statusById(project, task.statusId)
  return !!current && (sameName(current.name, status) || current.category === status)
}

const labelNames = (project: Project, task: Task) => task.labelIds.map((id) => project.labels.find((l) => l.id === id)?.name).filter(Boolean)

const searchText = (project: Project, task: Task) => `${task.title} ${labelNames(project, task).join(' ')} ${taskKey(project, task)}`.toLowerCase()

function taskLine(project: Project, task: Task, links: LinkBoard): string {
  const status = statusById(project, task.statusId)?.name ?? 'No status'
  const { state, activity } = task.agent
  const agent = state === 'idle' ? '' : ` · agent ${state}${activity ? `: ${activity}` : ''}`
  const labels = labelNames(project, task)
  return `- ${taskKey(project, task)} "${task.title}" · ${status}${labels.length ? ` · ${labels.join(', ')}` : ''}${agent}${blockedText(task, links)}`
}

/** " · blocked by SCP-12 (Review), starts once merged": only blockers that still hold it. */
function blockedText(task: Task, links: LinkBoard): string {
  const open = openBlockers(task, links)
  if (!open.length) return ''
  return ` · blocked by ${listKeys(open.map((b) => `${b.key} (${b.waitingOn})`))}${task.startWhenUnblocked ? ', starts once merged' : ''}`
}

/** Every link of the task, merged ones too, and the tasks that wait on it. */
function linkLines(task: Task, links: LinkBoard): string[] {
  const blockers = blockersOf(task, links).map((b) => `${b.key} "${b.task.title}" (${b.merged ? 'merged' : b.waitingOn})`)
  const dependents = dependentsOf(task.id, links.tasks).flatMap((t) => {
    const project = links.projects.find((p) => p.id === t.projectId)
    return project ? [keyOf(project, t)] : []
  })
  return [blockers.length ? `Blocked by: ${blockers.join(', ')}` : '', dependents.length ? `Blocks: ${dependents.join(', ')}` : ''].filter(Boolean)
}

function taskDetail(project: Project, task: Task): string {
  const links = linkBoardOf(useScop.getState())
  const maps = project.maps.filter((m) => task.mapIds.includes(m.id)).map((m) => m.name)
  const messages = task.thread
    .filter((e) => e.kind === 'message')
    .slice(-MAX_THREAD)
    .map((e) => `  - ${e.author === 'agent' ? 'Agent' : e.via === 'delegate' ? 'You, for the user' : 'User'}: ${clip(e.text.replace(/\s+/g, ' '), 300)}`)
  return [
    taskLine(project, task, links),
    ...linkLines(task, links),
    `Kind: ${kindMeta[task.kind].label} · priority ${priorityLabels[task.priority]}${maps.length ? ` · context ${maps.join(', ')}` : ''}`,
    task.workspace.worktree ? `Worktree: ${task.workspace.worktree.branch} at ${task.workspace.worktree.path}` : undefined,
    task.description.trim() ? `Description:\n${clip(task.description.trim(), 1500)}` : 'No description.',
    messages.length ? `Latest messages:\n${messages.join('\n')}` : undefined,
  ]
    .filter(Boolean)
    .join('\n')
}

function lookup(taskId: string): { task: Task; project: Project } {
  const { tasks, projects } = useScop.getState()
  const task = tasks.find((t) => t.id === taskId)!
  return { task, project: projects.find((p) => p.id === task.projectId)! }
}


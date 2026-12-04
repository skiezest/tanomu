import { canStop } from '@shared/agent-stop'
import type { DelegateToolCall, DelegateToolResult } from '@shared/bridge'
import { planApproval } from '@shared/approval'
import { withAsked } from '@shared/delegate-tools'
import { listKeys, makesCycle, openBlockers, type Blocker } from '@shared/blockers'
import type { Task } from '@shared/types'
import { answerPermission, approveTask, sendToAgent, startAgent, stopAgent } from '@/features/board'
import { optionFor } from '@shared/permissions'
import { isAgentBusy, kindMeta, statusById, statusOfCategory } from '@/features/board/taskMeta'
import { priorityLabels } from '@/ds'
import { newId, now } from '@/state/ids'
import { linkBoardOf, taskKey, useScop } from '@/state/store'
import { askToConfirm, recordChange } from '../changes'
import { fail, findProject, findTasks, ok, unknownProject, unknownTasks, type FoundTask, type ToolContext } from './lookup'
import { findByName, namesOf, sameName } from './validate'

type Args<T extends DelegateToolCall['tool']> = Extract<DelegateToolCall, { tool: T }>['args']

export function createTask(args: Args<'create_task'>, ctx: ToolContext): DelegateToolResult {
  const project = findProject(args.projectKey, ctx.projectId)
  if (!project) return unknownProject(args.projectKey)
  const blockers = findTasks(args.blockedBy ?? [])
  if ('missing' in blockers) return unknownTasks(blockers.missing)
  const blockedBy = [...new Set(blockers.found.map((f) => f.task.id))]

  // Work that builds on unmerged tasks waits in the Inbox, and starts once they are merged.
  const open = openBlockers({ blockedBy }, linkBoardOf(useScop.getState()))
  const start = args.start ?? true
  const hold = start && open.length > 0
  const backlog = statusOfCategory(project, 'backlog')
  const task = useScop.getState().addTask(project.id, {
    title: args.title.trim(),
    description: withAsked(args.asked, args.description),
    priority: args.priority ?? 0,
    labelIds: (args.labels ?? []).flatMap((name) => findByName(project.labels, name)?.id ?? []),
    kind: args.kind ?? 'code',
    mapIds: (args.mapNames ?? []).flatMap((name) => findByName(project.maps, name)?.id ?? []),
    attachments: ctx.files.filter((file) => args.attachments?.includes(file.name)),
    ...((!start || hold) && backlog ? { statusId: backlog.id } : {}),
    ...(blockedBy.length ? { blockedBy } : {}),
    ...(hold ? { startWhenUnblocked: true as const } : {}),
    thread: [
      { kind: 'event', id: newId(), createdAt: now(), text: filedBy(ctx), tone: 'neutral' },
      ...(open.length ? [{ kind: 'event' as const, id: newId(), createdAt: now(), text: blockedNote(open, hold), tone: 'neutral' as const }] : []),
    ],
  })
  if (start && !hold) void startAgent(task.id, undefined, 'delegate')

  const key = taskKey(project, task)
  const status = statusById(project, task.statusId)?.name ?? 'the board'
  const after = hold ? ` It waits for ${waitingOn(open)} and starts once ${open.length === 1 ? 'that is' : 'they are'} merged.` : start ? ' Its agent is starting.' : ''
  return ok(`Created ${key} "${task.title}" in ${status}.${after}`, task.id)
}

/** Who the task was filed for: you, another project's Delegate, or one of this project's tasks. */
function filedBy(ctx: ToolContext): string {
  if (ctx.fromTask) return `Filed by the **Delegate**, asked for by ${ctx.fromTask}`
  if (ctx.from) return `Filed by the **Delegate**, handed over by the ${ctx.from.name} Delegate`
  return 'Filed by the **Delegate** from your message'
}

/** "SCP-12 (Review)", "SCP-12 (Working) and SCP-13 (Inbox)". */
const waitingOn = (open: Blocker[]) => listKeys(open.map((b) => `${b.key} (${b.waitingOn})`))

/** The thread's line for a task that waits on others. */
const blockedNote = (open: Blocker[], held: boolean) => {
  const keys = listKeys(open.map((b) => `**${b.key}**`))
  return held ? `Blocked by ${keys}. Tanomu starts this task once ${open.length === 1 ? 'it is' : 'they are'} merged.` : `Blocked by ${keys}.`
}

/* ───────── Fields ───────── */

export function updateTask(args: Args<'update_task'>, ctx: ToolContext): DelegateToolResult {
  const resolved = findTasks(args.taskKeys)
  if ('missing' in resolved) return unknownTasks(resolved.missing)

  const lines: string[] = []
  for (const found of resolved.found) {
    const planned = plan(found, args)
    if ('error' in planned) return fail(planned.error)
    if (!planned.parts.length) continue
    const before = snapshot(useScop.getState().tasks.find((t) => t.id === found.task.id)!)
    const store = useScop.getState()
    store.updateTask(found.task.id, planned.patch)
    if (planned.statusId) store.setTaskStatus(found.task.id, planned.statusId, 'delegate')
    const summary = `${found.key} · ${planned.parts.join(', ')}`
    recordChange(ctx.turnId, summary, () => restore(found.task.id, before))
    lines.push(summary)
  }
  return lines.length ? ok(`Updated: ${lines.join('; ')}.`) : ok('Nothing to change: the tasks already look like that.')
}

type Plan = { patch: Partial<Task>; statusId?: string; parts: string[] } | { error: string }

/** What an update would change on one task, in words. */
function plan({ task, project, key }: FoundTask, args: Args<'update_task'>): Plan {
  const patch: Partial<Task> = {}
  const parts: string[] = []
  if (args.title !== undefined && args.title.trim() !== task.title) {
    patch.title = args.title.trim()
    parts.push(`title “${patch.title}”`)
  }
  if (args.description !== undefined && args.description !== task.description) {
    patch.description = args.description
    parts.push('description')
  }
  if (args.priority !== undefined && args.priority !== task.priority) {
    patch.priority = args.priority
    parts.push(`priority ${priorityLabels[args.priority]}`)
  }
  if (args.kind !== undefined && args.kind !== task.kind) {
    patch.kind = args.kind
    parts.push(kindMeta[args.kind].label)
  }

  if (args.labels || args.addLabels || args.removeLabels) {
    const names = [...(args.labels ?? []), ...(args.addLabels ?? []), ...(args.removeLabels ?? [])]
    const unknown = names.filter((name) => !findByName(project.labels, name))
    if (unknown.length) return { error: `${project.key} has no label ${unknown.map((n) => `"${n}"`).join(', ')}. Labels: ${namesOf(project.labels)}. Add one with scop_manage_label.` }
    const id = (name: string) => findByName(project.labels, name)!.id
    let labelIds = args.labels ? args.labels.map(id) : [...task.labelIds]
    labelIds = [...new Set([...labelIds, ...(args.addLabels ?? []).map(id)])].filter((l) => !(args.removeLabels ?? []).map(id).includes(l))
    if (labelIds.join() !== task.labelIds.join()) {
      patch.labelIds = labelIds
      const names = labelIds.map((l) => project.labels.find((x) => x.id === l)?.name).filter(Boolean)
      parts.push(names.length ? `labels ${names.join(', ')}` : 'no labels')
    }
  }

  if (args.mapNames) {
    const unknown = args.mapNames.filter((name) => !findByName(project.maps, name))
    if (unknown.length) return { error: `${project.key} has no mind map ${unknown.map((n) => `"${n}"`).join(', ')}. Maps: ${namesOf(project.maps)}.` }
    patch.mapIds = args.mapNames.map((name) => findByName(project.maps, name)!.id)
    parts.push(args.mapNames.length ? `context ${args.mapNames.join(', ')}` : 'no mind maps')
  }

  if (args.blockedBy) {
    const resolved = findTasks(args.blockedBy)
    if ('missing' in resolved) return { error: `There is no task ${resolved.missing.map((k) => `"${k}"`).join(', ')}. Use scop_get_state to find the keys.` }
    const ids = [...new Set(resolved.found.map((f) => f.task.id))]
    const keys = listKeys([...new Set(resolved.found.map((f) => f.key))])
    if (ids.includes(task.id)) return { error: `${key} can’t be blocked by itself.` }
    const { tasks } = useScop.getState()
    if (makesCycle(task.id, ids, tasks)) return { error: `${key} can’t wait on ${keys}: ${keys} already ${ids.length === 1 ? 'waits' : 'wait'} on ${key}, so neither would ever start.` }
    if (ids.join() !== (task.blockedBy ?? []).join()) {
      patch.blockedBy = ids.length ? ids : undefined
      parts.push(ids.length ? `blocked by ${keys}` : 'not blocked')
      if (task.startWhenUnblocked && !openBlockers({ blockedBy: ids }, linkBoardOf(useScop.getState())).length) parts.push('starts now')
    }
  }

  let statusId: string | undefined
  if (args.status) {
    const status = project.statuses.find((s) => sameName(s.name, args.status) || s.category === args.status)
    if (!status) return { error: `${key} has no status "${args.status}". Statuses: ${namesOf(project.statuses)}.` }
    if (status.id !== task.statusId) {
      statusId = status.id
      parts.push(`${statusById(project, task.statusId)?.name ?? 'No status'} → ${status.name}`)
    }
  }
  return { patch, statusId, parts }
}

const FIELDS = ['title', 'description', 'priority', 'kind', 'labelIds', 'mapIds', 'blockedBy', 'statusId'] as const

/** Undo brings the links back but not a hold: a task that started since keeps running. */
function snapshot(task: Task): Pick<Task, (typeof FIELDS)[number]> {
  return { title: task.title, description: task.description, priority: task.priority, kind: task.kind, labelIds: task.labelIds, mapIds: task.mapIds, blockedBy: task.blockedBy, statusId: task.statusId }
}

function restore(taskId: string, before: ReturnType<typeof snapshot>) {
  const store = useScop.getState()
  const { statusId, ...fields } = before
  store.updateTask(taskId, fields)
  store.setTaskStatus(taskId, statusId, 'user')
}

/* ───────── Agents ───────── */

export async function taskAction(args: Args<'task_action'>, ctx: ToolContext): Promise<DelegateToolResult> {
  const resolved = findTasks(args.taskKeys)
  if ('missing' in resolved) return unknownTasks(resolved.missing)
  const { found } = resolved
  const keys = found.map((f) => f.key).join(', ')
  const text = args.text?.trim()

  switch (args.action) {
    case 'start': {
      // A task blocked by unmerged work is held, not started: the user can start it early from its card.
      const board = linkBoardOf(useScop.getState())
      const waits = new Map(found.map(({ task }) => [task.id, isAgentBusy(task) ? [] : openBlockers(task, board)]))
      const held = found.filter(({ task }) => waits.get(task.id)!.length)
      const started = found.filter((f) => !held.includes(f))
      for (const { task } of started) void startAgent(task.id, undefined, 'delegate')
      for (const { task } of held.filter((f) => !f.task.startWhenUnblocked)) {
        useScop.getState().updateTask(task.id, { startWhenUnblocked: true })
        useScop.getState().appendEntry(task.id, { kind: 'event', id: newId(), createdAt: now(), text: blockedNote(waits.get(task.id)!, true), tone: 'neutral' })
      }
      const said: string[] = []
      if (started.length) {
        const startedKeys = started.map((f) => f.key).join(', ')
        recordChange(ctx.turnId, `Started ${startedKeys}`)
        said.push(`Started the agent on ${startedKeys}.`)
      }
      for (const { task, key } of held) {
        const open = waits.get(task.id)!
        recordChange(ctx.turnId, `${key} starts once ${listKeys(open.map((b) => b.key))} ${open.length === 1 ? 'is' : 'are'} merged`, () => useScop.getState().updateTask(task.id, { startWhenUnblocked: undefined }))
        said.push(`${key} waits for ${waitingOn(open)} and starts once ${open.length === 1 ? 'that is' : 'they are'} merged. To start it now, unlink it with scop_update_task blockedBy [].`)
      }
      return ok(said.join(' '), single(found))
    }
    case 'stop': {
      const running = found.filter(({ task }) => canStop(task.agent))
      for (const { task } of running) void stopAgent(task.id)
      if (!running.length) return ok(`No agent is running on ${keys}.`)
      const stopped = running.map((f) => f.key).join(', ')
      recordChange(ctx.turnId, `Stopped ${stopped}`)
      return ok(`Stopped ${stopped}.`, single(running))
    }
    case 'answer':
    case 'send_back': {
      if (!text) return fail(`Say what to tell ${keys}: pass it as text.`)
      // A busy agent gets it once its turn ends (features/board/queue.ts).
      const queued = found.filter(({ task }) => isAgentBusy(task) && !task.agent.permission).map((f) => f.key)
      for (const { task } of found) void sendToAgent(task.id, text, [], 'delegate')
      recordChange(ctx.turnId, `${args.action === 'answer' ? 'Answered' : 'Replied on'} ${keys} · “${clip(text)}”`)
      const later = queued.length ? ` ${listKeys(queued)} ${queued.length === 1 ? 'is' : 'are'} busy: the message is queued and goes when ${queued.length === 1 ? 'its' : 'their'} turn ends.` : ''
      return ok(`Posted on ${keys}; ${found.length === 1 ? 'its agent is' : 'their agents are'} picking it up.${later}`, single(found))
    }
    case 'approve': {
      const inReview = found.filter(({ task, project }) => statusById(project, task.statusId)?.category === 'review')
      if (!inReview.length) return fail(`${keys} ${found.length === 1 ? 'is' : 'are'} not in Review.`)
      const said: string[] = []
      let failed = 0
      for (const { task, project, key } of inReview) {
        const from = task.statusId
        const plan = planApproval(task, project)
        const result = await approveTask(task.id, 'delegate')
        if (!result.ok) failed++
        said.push(`${key}: ${result.text}`)
        if (!result.ok) continue
        // Only a plain move can be undone; a merged PR or branch stays merged.
        const undo = plan.step.kind === 'none' ? () => useScop.getState().setTaskStatus(task.id, from, 'user') : undefined
        recordChange(ctx.turnId, `Approved ${taskKey(project, task)}`, undo)
      }
      const text = `Approved. ${said.join('; ')}.`
      return failed === inReview.length ? fail(text) : ok(text, single(inReview))
    }
    case 'allow':
    case 'always_allow':
    case 'deny': {
      const waiting = found.filter(({ task }) => task.agent.permission)
      if (!waiting.length) return fail(`${keys} ${found.length === 1 ? 'is' : 'are'} not waiting on a permission.`)
      const decision = args.action === 'always_allow' ? 'always' : args.action
      const lines = waiting.map(({ task, key }) => {
        const request = task.agent.permission!
        const offered = optionFor(request, decision)
        void answerPermission(task.id, decision, decision === 'deny' ? text : undefined, 'delegate')
        return `${key} · ${offered?.label ?? 'Allow once (this one is risky, so no rule)'} · \`${clip(request.summary, 80)}\``
      })
      recordChange(ctx.turnId, `Answered ${lines.length === 1 ? 'a permission' : `${lines.length} permissions`}: ${waiting.map((f) => f.key).join(', ')}`)
      return ok(`${lines.join('\n')}\nThe agent${waiting.length === 1 ? ' is' : 's are'} carrying on.`, single(waiting))
    }
    case 'delete': {
      const titles = found.length === 1 ? `${keys} “${clip(found[0].task.title)}”` : `${found.length} tasks (${keys})`
      askToConfirm(ctx.turnId, `Delete ${titles}`, () => {
        for (const { task } of found) {
          if (canStop(task.agent)) void stopAgent(task.id)
          useScop.getState().deleteTask(task.id)
        }
      })
      return ok(`Waiting for the user to confirm deleting ${keys} in Tanomu. Nothing is deleted yet; do not call this again.`)
    }
  }
}

/** The task to show as a ticket under the reply, when there's exactly one. */
const single = (found: FoundTask[]) => (found.length === 1 ? found[0].task.id : undefined)

const clip = (text: string, max = 60) => (text.length > max ? `${text.slice(0, max - 1)}…` : text)

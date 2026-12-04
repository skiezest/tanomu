import type { DelegateToolCall, DelegateToolResult } from '@shared/bridge'
import type { ExternalSession } from '@shared/sessions'
import { SESSION_TOOL_NAMES, clip } from '@shared/sessions'
import type { ID, Project } from '@shared/types'
import { bridge } from '@/bridge'
import { timeAgo } from '@/features/board/time'
import { importSession, taskForSession } from '@/features/import/importSession'
import { taskKey, useScop } from '@/state/store'
import { recordChange } from '../changes'
import { fail, findProject, ok, unknownProject, type ToolContext } from './lookup'

type Args = Extract<DelegateToolCall, { tool: 'import_sessions' }>['args']

const MAX_LISTED = 25

async function sessionsOf(project: Project): Promise<ExternalSession[] | string> {
  if (!project.repoPath && bridge.platform !== 'web') return `${project.key} has no folder, so there are no sessions to import. Set one with scop_manage_project.`
  return bridge.sessions.list(project.repoPath ?? '')
}

/** get_state "sessions": Claude Code and Codex sessions that ran in the project's folder, for the Delegate to pick from. */
export async function listSessions(projectKey: string | undefined, search: string | undefined, home?: ID): Promise<DelegateToolResult> {
  const project = findProject(projectKey, home)
  if (!project) return unknownProject(projectKey)
  const found = await sessionsOf(project)
  if (typeof found === 'string') return fail(found)
  const words = (search ?? '').toLowerCase().split(/\s+/).filter(Boolean)
  const shown = found.filter((s) => words.every((w) => `${s.title} ${s.branch ?? ''} ${s.prompts.join(' ')}`.toLowerCase().includes(w))).slice(0, MAX_LISTED)
  if (!shown.length) return ok(`No ${words.length ? 'matching ' : ''}Claude Code or Codex sessions ran in ${project.key}'s folder.`)
  return ok(
    shown
      .map((s) => {
        const task = taskForSession(s.id)
        const facts = [
          SESSION_TOOL_NAMES[s.tool],
          s.branch && `branch ${s.branch}`,
          timeAgo(s.updatedAt),
          s.live && 'still active',
          s.resumable ? 'continues the same conversation' : 'starts a new conversation',
          s.prUrl && `PR ${s.prUrl}`,
          task && `already in Tanomu as ${taskKey(project, task)}`,
        ].filter(Boolean)
        return `- ${s.id} "${s.title}" · ${facts.join(' · ')}\n  Asked: ${clip(s.prompts[0].replace(/\s+/g, ' '), 200)}${s.lastReply ? `\n  Stopped at: ${clip(s.lastReply.replace(/\s+/g, ' '), 200)}` : ''}`
      })
      .join('\n'),
  )
}

/** Turns the chosen sessions into tasks that continue them. */
export async function importSessions(args: Args, ctx: ToolContext): Promise<DelegateToolResult> {
  const project = findProject(args.projectKey, ctx.projectId)
  if (!project) return unknownProject(args.projectKey)
  const found = await sessionsOf(project)
  if (typeof found === 'string') return fail(found)
  const wanted = args.sessionIds.map((id) => id.replace(/^(claude|codex):/, ''))
  const missing = wanted.filter((id) => !found.some((s) => s.id === id))
  if (missing.length) return fail(`No session ${missing.join(', ')} ran in ${project.key}'s folder. List them with scop_get_state focus "sessions".`)

  const lines: string[] = []
  let single: string | undefined
  for (const session of found.filter((s) => wanted.includes(s.id))) {
    const already = taskForSession(session.id)
    if (already) {
      lines.push(`${taskKey(project, already)} already continues "${session.title}"`)
      continue
    }
    const task = importSession(project, session, { continueNow: args.start ?? true })
    const key = taskKey(project, task)
    recordChange(ctx.turnId, `Imported ${key} from ${SESSION_TOOL_NAMES[session.tool]}`, () => useScop.getState().deleteTask(task.id))
    lines.push(`${key} "${task.title}" ${session.resumable ? 'continues its session' : 'starts a new conversation from it'}${session.live ? ' (it was still active in its own app)' : ''}`)
    single = lines.length === 1 ? task.id : undefined
  }
  return ok(`${lines.join('; ')}.`, single)
}

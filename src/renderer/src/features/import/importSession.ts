import type { ExternalSession } from '@shared/sessions'
import { SESSION_TOOL_NAMES, handoverPrompt, importedDescription } from '@shared/sessions'
import type { ID, Project, Task, TaskWorkspace } from '@shared/types'
import { briefAgent } from '@/features/board/agentActions'
import { statusOfCategory } from '@/features/board/taskMeta'
import { newId, now } from '@/state/ids'
import { taskKey, useScop } from '@/state/store'

/** The task already continuing this session, if it was imported before (or Scop ran it). */
export function taskForSession(sessionId: string): Task | undefined {
  return useScop.getState().tasks.find((task) => task.origin?.sessionId === sessionId || task.agent.sessionId === sessionId)
}

/**
 * Turns a Claude Code or Codex session into a task in `project`. The task keeps the
 * session's folder and branch and, when its folder still exists, continues the same
 * conversation: Resume (or `continueNow`) picks it up where it stopped.
 */
export function importSession(project: Project, session: ExternalSession, options: { continueNow?: boolean } = {}): Task {
  const existing = taskForSession(session.id)
  if (existing) return existing

  const tool = SESSION_TOOL_NAMES[session.tool]
  const inbox = statusOfCategory(project, 'backlog')
  const thread: Task['thread'] = [{ kind: 'event', id: newId(), createdAt: now(), text: `Imported from a **${tool}** session, “${session.title}”`, tone: 'neutral' }]
  if (session.live) {
    thread.push({ kind: 'event', id: newId(), createdAt: now(), text: `It was still active in ${tool}. Close it there before continuing here, so two agents don't change the same files.`, tone: 'warning' })
  }
  if (!session.resumable) {
    const why = session.workedIn ? `It ran from another app's folder, so it can't be resumed here` : 'Its folder is gone'
    thread.push({ kind: 'event', id: newId(), createdAt: now(), text: `${why}: the agent starts a new conversation from the description.`, tone: 'neutral' })
  }

  const task = useScop.getState().addTask(project.id, {
    title: session.title,
    description: importedDescription(session),
    kind: 'code',
    workspace: session.resumable || session.workedIn ? workspaceFor(project, session) : {},
    agent: session.resumable ? { state: 'stopped', sessionId: session.id, provider: session.tool } : { state: 'idle' },
    origin: { tool: session.tool, sessionId: session.id, title: session.title, importedAt: now() },
    ...(inbox ? { statusId: inbox.id } : {}),
    thread,
  })
  if (options.continueNow) void continueImported(task.id)
  return task
}

/** Hands the imported session its first Scop turn: it now reports on the ticket. */
export function continueImported(taskId: ID): Promise<void> {
  const { tasks, projects } = useScop.getState()
  const task = tasks.find((t) => t.id === taskId)
  const project = task && projects.find((p) => p.id === task.projectId)
  if (!task || !project) return Promise.resolve()
  return briefAgent(taskId, handoverPrompt(taskKey(project, task)))
}

/** A session in a worktree keeps that worktree; one in the repository itself runs there. */
function workspaceFor(project: Project, session: ExternalSession): TaskWorkspace {
  const folder = session.workedIn ?? session.cwd
  if (folder === project.repoPath) return {}
  if (session.inWorktree && session.branch) return { worktree: { path: folder, branch: session.branch, base: session.base ?? 'HEAD' } }
  return { cwd: folder }
}

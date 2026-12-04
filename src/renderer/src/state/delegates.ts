import type { DelegateConversation, DelegateMessage, ID, Project, Task, Workspace } from '@shared/types'

/**
 * Each project has its own Delegate conversation: every message carries the project
 * whose conversation it is in. Workspaces saved before that (or by an older build after
 * a rollback) have messages without one; these give each a project, so each project's
 * thread reads on its own and no message is lost. Pure.
 */

/** A task key in text: "OPA-14". Project keys are 1 to 5 letters or digits, starting with a letter. */
const TASK_KEY = /\b([A-Z][A-Z0-9]{0,4})-\d+\b/g

/** Something the Delegate said on its own (an update, a relayed question), or another Delegate's message: not in reply to you. */
const onItsOwn = (message: DelegateMessage) => message.author === 'delegate' && (message.update || message.question !== undefined || message.from !== undefined)

/**
 * The conversation in the pieces that move together: what you said with the Delegate's
 * reply, or one thing it said on its own.
 */
function exchanges(messages: readonly DelegateMessage[]): DelegateMessage[][] {
  const out: DelegateMessage[][] = []
  for (const message of messages) {
    const last = out.at(-1)
    if (!last || message.author === 'user' || onItsOwn(message) || onItsOwn(last[0])) out.push([message])
    else last.push(message)
  }
  return out
}

/**
 * The project an exchange is about: the one a message of it already names, else the one
 * its tasks belong to most (ticket cards, questions, keys in the text).
 */
function projectOf(exchange: readonly DelegateMessage[], taskProject: ReadonlyMap<ID, ID>, keyProject: ReadonlyMap<string, ID>): ID | undefined {
  const named = exchange.find((m) => m.projectId)?.projectId
  if (named) return named
  const votes = new Map<ID, number>()
  const vote = (projectId: ID | undefined) => projectId && votes.set(projectId, (votes.get(projectId) ?? 0) + 1)
  for (const message of exchange) {
    for (const taskId of message.taskRefs ?? []) vote(taskProject.get(taskId))
    if (message.question) vote(taskProject.get(message.question.taskId))
    for (const text of [message.text, message.ask?.question, ...(message.changes ?? []).map((c) => c.summary)]) {
      for (const match of text?.matchAll(TASK_KEY) ?? []) vote(keyProject.get(match[1]))
    }
  }
  // Most votes wins; on a tie, the project named first (Map keeps insertion order).
  let best: ID | undefined
  for (const [projectId, count] of votes) if (best === undefined || count > votes.get(best)!) best = projectId
  return best
}

/**
 * Gives every message a project, keeping the ones it has. An exchange goes to the project
 * of the tasks it touched; one that touched no task (a setting, a question about the code)
 * stays with the exchange before it, as it was likely a follow-up, or at the very start
 * with the first one that did. A conversation that touched no task at all goes to `fallback`.
 * Returns the same array when every message has a project already.
 */
export function withProjects(
  messages: DelegateMessage[],
  tasks: readonly Pick<Task, 'id' | 'projectId'>[],
  projects: readonly Pick<Project, 'id' | 'key'>[],
  fallback: ID,
): DelegateMessage[] {
  if (messages.every((m) => m.projectId)) return messages
  const taskProject = new Map(tasks.map((t) => [t.id, t.projectId]))
  const keyProject = new Map(projects.map((p) => [p.key, p.id]))
  const pieces = exchanges(messages).map((exchange) => ({ exchange, projectId: projectOf(exchange, taskProject, keyProject) }))
  let carried = pieces.find((p) => p.projectId)?.projectId ?? fallback
  return pieces.flatMap((piece) => {
    carried = piece.projectId ?? carried
    const projectId = carried
    return piece.exchange.map((m) => (m.projectId ? m : { ...m, projectId }))
  })
}

/** Messages by project, each project's in order. */
export function byProject(messages: readonly DelegateMessage[]): Map<ID, DelegateMessage[]> {
  const out = new Map<ID, DelegateMessage[]>()
  for (const message of messages) {
    if (!message.projectId) continue
    out.set(message.projectId, [...(out.get(message.projectId) ?? []), message])
  }
  return out
}

/**
 * Brings a saved workspace to one conversation per project: every current message gets a
 * project, and each earlier conversation without one becomes one per project it touched,
 * at the same place in history. Workspaces already done pass through unchanged.
 */
export function migrateDelegates(workspace: Workspace): Workspace {
  const fallback = workspace.projects[0]?.id
  const history = workspace.delegateHistory ?? []
  if (!fallback) return workspace
  const tag = (messages: DelegateMessage[]) => withProjects(messages, workspace.tasks, workspace.projects, fallback)

  const delegate = tag(workspace.delegate ?? [])
  const delegateHistory = history.flatMap((conversation): DelegateConversation[] => {
    if (conversation.projectId) return [conversation]
    const pieces = [...byProject(tag(conversation.messages))]
    return pieces.map(([projectId, messages]) => ({
      ...conversation,
      id: pieces.length > 1 ? `${conversation.id}:${projectId}` : conversation.id,
      projectId,
      messages,
    }))
  })
  const unchanged = delegate === workspace.delegate && delegateHistory.every((c, i) => c === history[i]) && delegateHistory.length === history.length
  return unchanged ? workspace : { ...workspace, delegate, delegateHistory }
}

/**
 * Messages to other Delegates still waiting when the workspace was saved: the app quit or
 * reloaded mid-exchange, so no answer is coming. They read as unanswered instead of waiting forever.
 */
export function settleExchanges(workspace: Workspace): Workspace {
  const settle = (messages: DelegateMessage[]) =>
    messages.some((m) => m.exchanges?.some((e) => e.state === 'waiting'))
      ? messages.map((m) =>
          m.exchanges?.some((e) => e.state === 'waiting')
            ? { ...m, exchanges: m.exchanges.map((e) => (e.state === 'waiting' ? { ...e, state: 'failed' as const, error: 'Tanomu closed before it answered.' } : e)) }
            : m,
        )
      : messages
  const delegate = settle(workspace.delegate ?? [])
  return delegate === workspace.delegate ? workspace : { ...workspace, delegate }
}

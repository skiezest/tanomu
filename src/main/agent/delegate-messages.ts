import type { AgentEvent, DelegateToolResult } from '@shared/bridge'
import { clipReply } from '@shared/delegate-peers'
import { taskMessageRefusal, type TaskMessage } from '@shared/delegate-tasks'
import type { ID } from '@shared/types'
import { createEntry } from './entries'
import type { RunContext } from './relay'

/** What a task's message to its Delegate needs: a way to ask it (the Delegate service), and the run's events. */
export interface DelegateMessageDeps {
  ask(projectId: ID, message: TaskMessage): Promise<DelegateToolResult>
  emit(event: AgentEvent): void
  newId(): string
  now(): string
}

/**
 * Carries out a task agent's `scop_message_delegate` (src/shared/delegate-tasks.ts): checks the guards,
 * puts the message on the task's thread, asks the project's Delegate and waits for its reply, which
 * lands under the message on the thread and comes back to the agent as the tool's result.
 * Throws with the reason when the message can't go or got no answer.
 */
export async function messageDelegate(text: string, run: RunContext, deps: DelegateMessageDeps): Promise<string> {
  const count = (run.delegateMessages ??= { sent: 0, waiting: false })
  const refusal = taskMessageRefusal({ text, sent: count.sent, waiting: count.waiting })
  if (refusal) throw new Error(refusal)

  const message: TaskMessage = { taskId: run.taskId, taskKey: run.taskKey ?? 'This task', taskTitle: run.taskTitle ?? '', text: text.trim() }
  const entryId = deps.newId()
  deps.emit({ type: 'entry', taskId: run.taskId, runId: run.runId, entry: createEntry({ kind: 'delegate', agent: run.agent, text: message.text, state: 'waiting' }, entryId, deps.now()) })
  const settle = (patch: { state: 'answered' | 'failed'; reply?: string; error?: string; taskRefs?: ID[] }) =>
    deps.emit({ type: 'entry-update', taskId: run.taskId, runId: run.runId, entryId, patch })

  count.sent++
  count.waiting = true
  try {
    const result = await deps.ask(run.projectId, message).catch((error: unknown): DelegateToolResult => ({ ok: false, text: error instanceof Error ? error.message : String(error) }))
    if (!result.ok) {
      settle({ state: 'failed', error: result.text })
      throw new Error(`The Delegate didn't answer: ${result.text}`)
    }
    settle({ state: 'answered', reply: clipReply(replyOf(result.text)), ...(result.taskRefs?.length && { taskRefs: result.taskRefs }) })
    return result.text
  } finally {
    count.waiting = false
  }
}

/** The reply inside the tool's result (replyForTask), for the thread. */
function replyOf(result: string): string {
  return /<delegate-reply>\n([\s\S]*?)\n<\/delegate-reply>/.exec(result)?.[1] ?? result
}

import type { Task, ThreadEntry } from '@shared/types'
import { summaryLine } from '@shared/subagent-result'

export interface CardAgentRow {
  id: string
  name: string
  /** The lead agent first, then the subagents it spawned. */
  role: 'lead' | 'subagent'
  state: 'running' | 'done' | 'error'
  /** What it is doing right now, or how it ended. */
  line: string
}

/** How long a finished subagent keeps its row, so you see it end before it leaves. */
export const FINISHED_ROW_MS = 8000

/**
 * The agents working on a task, as rows for its board card: the lead agent with
 * its live activity, then each subagent with its latest tool step or result.
 * Finished subagents leave a few seconds after they end.
 */
export function cardAgentRows(task: Task, now: number): CardAgentRow[] {
  const subagents = task.thread.filter(
    (e): e is Extract<ThreadEntry, { kind: 'subagent' }> =>
      e.kind === 'subagent' && (e.state === 'running' || (!!e.finishedAt && now - Date.parse(e.finishedAt) < FINISHED_ROW_MS)),
  )
  const delegating = subagents.filter((s) => s.state === 'running').length
  const lead: CardAgentRow = {
    id: 'lead',
    name: 'Tanomu',
    role: 'lead',
    state: 'running',
    // While subagents work, their rows carry the detail; the lead says it is coordinating.
    line: delegating > 0 ? `Coordinating ${delegating} subagent${delegating > 1 ? 's' : ''}` : summaryLine(task.agent.activity || '') || 'Working',
  }
  return [
    lead,
    ...subagents.map((entry) => ({
      id: entry.agent.id,
      name: entry.agent.name,
      role: 'subagent' as const,
      state: entry.state,
      line: summaryLine(
        entry.state === 'running' ? latestStep(task.thread, entry.agent.id) ?? entry.task : entry.result || (entry.state === 'error' ? 'Failed' : 'Finished'),
      ) || 'Finished',
    })),
  ]
}

function latestStep(thread: ThreadEntry[], agentId: string): string | undefined {
  for (let i = thread.length - 1; i >= 0; i--) {
    const entry = thread[i]
    if (entry.kind === 'tool' && entry.agent.id === agentId) return entry.summary
  }
  return undefined
}

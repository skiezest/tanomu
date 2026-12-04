import type { AgentEvent } from '@shared/bridge'
import { FINISHED_WITHOUT_REVIEW, FINISH_TRIES, finishesWithoutReview, handBackBrief } from '@shared/approval'
import type { ID, Project, Task } from '@shared/types'

/**
 * Finishing tasks without review (ApproveSetting.skipReview). An agent asking for Review in a
 * project that skips it doesn't move the card: Scop waits for its run to end, so the agent's last
 * commits are in what gets merged, then runs the project's approval step and moves the card to
 * Done. A step that fails hands the task back to the agent with the reason; after FINISH_TRIES
 * failures in a row it stops in Review for the user instead. Wired to the store and the bridge
 * in agentActions; kept apart from them so it can be tested.
 */

export type FinishOutcome =
  | { ok: true; /** What the step did ("Merged `b` into `main`"); none when there was nothing to do. */ did?: string }
  | { ok: false; title: string; reason: string; /** The step, as in "couldn't merge into main". */ step: string }

export interface FinishDeps {
  lookup(taskId: ID): { task: Task; project: Project } | undefined
  /** The event, applied to the store as usual. */
  apply(event: AgentEvent): void
  /** Runs the project's approval step and, when it works, moves the card to Done. */
  approve(taskId: ID): Promise<FinishOutcome>
  /** An approval step is running for the task already (someone pressed Approve). */
  approving(taskId: ID): boolean
  note(taskId: ID, text: string, tone: 'success' | 'warning' | 'danger'): void
  /** Gives the agent a turn with this prompt. */
  handBack(taskId: ID, prompt: string): void
  /** Stops the card in Review, saying why. */
  toReview(taskId: ID, title: string, reason: string): void
}

const busy = (task: Task) => task.agent.state === 'running' || task.agent.state === 'queued'

export function createFinisher(deps: FinishDeps) {
  /** Tasks whose agent reported the work finished; finished once its run ends. */
  const pending = new Set<ID>()
  /** Failed finishes in a row, per task. */
  const tries = new Map<ID, number>()

  async function finish(taskId: ID): Promise<void> {
    if (deps.approving(taskId)) return
    const outcome = await deps.approve(taskId)
    if (outcome.ok) {
      tries.delete(taskId)
      deps.note(taskId, `${FINISHED_WITHOUT_REVIEW}.${outcome.did ? ` ${outcome.did}.` : ''}`, 'success')
      return
    }
    const count = (tries.get(taskId) ?? 0) + 1
    if (count >= FINISH_TRIES) {
      tries.delete(taskId)
      deps.toReview(taskId, outcome.title, `${outcome.reason} Tried ${count} times, so it stopped in Review for you.`)
      return
    }
    tries.set(taskId, count)
    deps.note(taskId, `${outcome.title}: ${outcome.reason} Handed it back to the agent.`, 'warning')
    deps.handBack(taskId, handBackBrief(outcome.step, outcome.reason, count))
  }

  /** Every agent event passes through here on its way to the store. Resolves once a finish it started is over. */
  function route(event: AgentEvent): Promise<void> | undefined {
    if (event.type === 'status') {
      const found = deps.lookup(event.taskId)
      if (found && finishesWithoutReview(event, found.task, found.project)) {
        pending.add(event.taskId)
        return busy(found.task) ? undefined : (pending.delete(event.taskId), finish(event.taskId))
      }
      // Moved anywhere else (back to work, a failed run handed back): nothing to finish.
      pending.delete(event.taskId)
    }
    deps.apply(event)
    const state = event.type === 'agent' ? event.patch.state : undefined
    if (event.type !== 'agent' || !state || state === 'running' || state === 'queued' || !pending.has(event.taskId)) return undefined
    pending.delete(event.taskId)
    // A stopped or failed run is left where it is, as any other.
    return state === 'done' ? finish(event.taskId) : undefined
  }

  return { route, finish }
}

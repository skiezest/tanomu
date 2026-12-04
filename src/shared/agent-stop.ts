import type { AgentState } from './types'

/**
 * The one rule for when a task offers Stop: whenever an agent process for it is alive or on its way. Every Stop
 * (the card, its right-click menu, the task page, the review, the Agents list, the command palette and the menu
 * bar) asks this, never the card's column, so a task in any step (Working, a checkpoint, Review) can be stopped.
 *
 * - `queued`: a run is pending. Its worktree is being made or set up, its request is on the way, or main is still
 *   launching the CLI. Stop calls it off.
 * - `running`: the CLI is alive, including while it waits on background work or retries after a usage limit.
 * - A pending permission: the CLI is alive, paused on your answer (its state reads `waiting`).
 *
 * A `waiting` run without a permission asked a question and has exited, so there is nothing to stop. Stop on a
 * task whose process is already gone (lost to a crash) still settles it: main reports it stopped.
 */
export function canStop(agent: Pick<AgentState, 'state' | 'permission'>): boolean {
  return agent.state === 'running' || agent.state === 'queued' || !!agent.permission
}

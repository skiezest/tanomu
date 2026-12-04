import type { AgentRunRequest } from '@shared/bridge'

/**
 * A running agent's tools are fixed when its CLI starts: connectors the user adds or turns on
 * afterwards (in Scop or on claude.ai) don't reach it. Instead of telling the user to start a new
 * task, the run restarts itself: Scop ends the CLI once its turn is over and resumes the same
 * session in a new run, built from the settings as they are now (SCP-55).
 */

/** A run's connectors: Scop's own by id, and the claude.ai ones that load in it, by the account's names. */
export interface RunConnectorNames {
  servers: string[]
  claudeAi: string[]
}

/** What a run's connectors were, to tell when the project's have changed since it started. */
export function connectorKey({ servers, claudeAi }: RunConnectorNames): string {
  return JSON.stringify([[...servers].sort(), [...claudeAi].sort()])
}

/** The agent asked for a restart: what the tool answers, so it ends its turn and doesn't wait. */
export function restartReply(): string {
  return [
    'Tanomu restarts your session as soon as this turn ends: the same conversation, in a new run with the connectors, MCP servers and settings as they are now.',
    'End your turn now: say in one line what the restart is for, and start nothing else (no background commands or subagents, which would hold the turn open).',
    'The new run starts with a message telling you to carry on. Don’t ask the user to start a new task or restart Tanomu for this.',
  ].join(' ')
}

/** Why a run restarts when its turn ends. */
export interface RestartCause {
  /** The agent asked for it (scop_restart_session), for this. */
  reason?: string
  /** The user's message, to hand to the new run: they wrote after the project's connectors changed, or while it was restarting. */
  followUp?: AgentRunRequest
}

/** Two messages written before the run could take either: the later request, with both texts and every attachment. */
export function mergeFollowUp(earlier: AgentRunRequest | undefined, later: AgentRunRequest): AgentRunRequest {
  if (!earlier) return later
  return { ...later, prompt: `${earlier.prompt}\n\n${later.prompt}`, attachments: [...(earlier.attachments ?? []), ...(later.attachments ?? [])] }
}

/** The first message of the resumed session. */
export function restartPrompt(reason: string | undefined, connectors: string[]): string {
  const why = reason?.trim() ? `Tanomu restarted your session, as you asked, to ${phrase(reason)}.` : 'Tanomu restarted your session because the connectors for this project changed since it started.'
  const loaded = connectors.length ? ` This run has these connectors: ${connectors.join(', ')}.` : ' This run has no connectors from the user.'
  return `${why}${loaded} Check that the tools you need are there, then carry on from where you left off. If one is still missing, tell the user which and what turns it on (Settings › Integrations, for this project) instead of asking them to start a new task.`
}

/** What the thread shows when a run restarts. */
export function restartEvent(reason: string | undefined): string {
  return reason?.trim() ? `Restarted the agent’s session to ${phrase(reason)}.` : 'Restarted the agent’s session to load the connectors changed since it started.'
}

/** Names of a run's connectors, for the agent. */
export function connectorNames({ servers, claudeAi }: RunConnectorNames): string[] {
  return [...servers, ...claudeAi.map((name) => `${name} (claude.ai)`)]
}

/** "Load the Slack connector." as it reads after "to": "load the Slack connector". */
function phrase(reason: string): string {
  const text = reason.trim().replace(/[.!]+$/, '').replace(/^to\s+/i, '')
  // A capital only goes when it starts a verb: "Notion connector" keeps its name.
  return /^(Load|Pick|Get|Use|Add|Reload|Refresh|Apply|Bring|Connect|Turn)\b/.test(text) ? text[0].toLowerCase() + text.slice(1) : text
}

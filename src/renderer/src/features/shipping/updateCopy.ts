/*
 * The words the update toast and Settings › About use for Restart to update.
 * Plain functions so each state's copy is tested (updateCopy.test.ts).
 */

/** Under "Version x is ready": what Restart to update does. */
export const READY_BODY = 'If agents are working, it waits until they finish.'

/** While Restart to update waits for running agents. */
export function waitingTitle(agents: number): string {
  if (agents <= 0) return 'Restarting'
  return agents === 1 ? 'Waiting for an agent to finish' : `Waiting for ${agents} agents to finish`
}

/** The toast's line: what happens after the wait. */
export function waitingBody(version: string): string {
  return `Then Tanomu restarts into ${version}.`
}

/** Settings › About's line, which has room to say that skipping the wait loses nothing. */
export function waitingHint(version: string): string {
  return `${waitingBody(version)} Restart now to skip the wait: agents pick up again afterwards.`
}

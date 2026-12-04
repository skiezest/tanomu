/**
 * When a project's Delegate resumes its Claude Code session and when it starts a fresh one. Pure.
 *
 * Every Delegate turn is a new Claude Code process that resumes the project's session, so each
 * call re-reads the whole conversation. Measured in SCP-87, Delegate sessions grew to ~200K tokens
 * (p90 of a turn's first call), and a turn more than an hour after the last one found the prompt
 * cache gone and wrote all of it again at twice the price of input. A fresh session costs its
 * ~25K-token prefix plus the recent messages Scop replays (prompt.ts, `recentHistory`), so past
 * either point starting over is the cheaper way to carry on.
 */

export interface DelegateSession {
  id: string
  /** Claude Code keeps sessions per folder, so a session only resumes in the folder it started in. */
  cwd: string
  /** The Claude account it runs on: each keeps its sessions in its own folder, so it only resumes there. */
  account?: string
  /** When its last turn ended, in ms. */
  endedAt: number
  /** What the last call of its last turn read, in tokens: the context the next turn starts from. */
  contextTokens?: number
  /** The projects block (prompt.ts, `projectsBlock`) the session last saw, so an unchanged board isn't sent again. */
  projects?: string
}

/**
 * Claude Code caches a session for an hour (`ttl: "1h"` on its requests). A little under that, so a
 * turn that starts just before the hour isn't caught by it running out mid-turn.
 */
export const CACHE_LIFETIME_MS = 55 * 60_000

/** Past this much context a fresh session is cheaper within a turn or two. Claude Code's own compaction starts far later. */
export const FRESH_AT_TOKENS = 100_000

/** The session to resume in `cwd` on `account`, or undefined to start a fresh one. */
export function sessionToResume(saved: DelegateSession | undefined, cwd: string, now: number, account?: string): DelegateSession | undefined {
  if (!saved || saved.cwd !== cwd) return undefined
  if (account !== undefined && saved.account !== undefined && saved.account !== account) return undefined
  if (now - saved.endedAt > CACHE_LIFETIME_MS) return undefined
  if ((saved.contextTokens ?? 0) >= FRESH_AT_TOKENS) return undefined
  return saved
}

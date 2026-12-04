import type { Task } from '@shared/types'

/**
 * claude.ai artifacts. Claude Code reads an artifact link only with its Artifact tool (action "read"):
 * WebFetch is refused once Artifact is denied, and curl gets the page's shell. Under `claude -p` the tool
 * is off unless CLAUDE_CODE_ARTIFACT is set (checked with 2.1.328), and switching it on brings Artifact,
 * ArtifactComments and ArtifactData, about 13K tokens re-read on every call. So a run carries it only when
 * the task has an artifact link to read; every other run keeps it off.
 */

/** claude.ai/artifact/{id} and claude.ai/code/artifact/{uuid}, on claude.ai or a subdomain such as preview.claude.ai. */
const ARTIFACT_LINK = /(?:^|[^\w.-])(?:[a-z0-9-]+\.)*claude\.ai\/(?:code\/)?artifact\/[\w-]+/i

export function hasArtifactLink(text: string | undefined): boolean {
  return !!text && ARTIFACT_LINK.test(text)
}

/** Whether a run needs the Artifact tool: this turn, the task's brief, or a message in its thread links an artifact. */
export function needsArtifacts(task: Pick<Task, 'title' | 'description' | 'thread'>, prompt: string): boolean {
  if (hasArtifactLink(prompt) || hasArtifactLink(task.title) || hasArtifactLink(task.description)) return true
  return task.thread.some((entry) => entry.kind === 'message' && hasArtifactLink(entry.text))
}

/**
 * The environment for a run with artifacts on or off. "0" keeps them off even when the user's shell
 * sets CLAUDE_CODE_ARTIFACT, so ArtifactComments and ArtifactData can't ride along either.
 */
export function artifactEnv(env: NodeJS.ProcessEnv, on: boolean): NodeJS.ProcessEnv {
  return { ...env, CLAUDE_CODE_ARTIFACT: on ? '1' : '0' }
}

/**
 * Whether `claude auth status` says Claude Code is signed in with a claude.ai account, which the
 * Artifact tool needs (an API key or Console login doesn't load it). Undefined when it can't say.
 */
export function signedInToClaudeAi(statusOutput: string): boolean | undefined {
  const json = statusOutput.slice(statusOutput.indexOf('{'), statusOutput.lastIndexOf('}') + 1)
  try {
    const status = JSON.parse(json) as { loggedIn?: unknown; authMethod?: unknown }
    if (status.loggedIn === false) return false
    return typeof status.authMethod === 'string' ? status.authMethod === 'claude.ai' : undefined
  } catch {
    return undefined
  }
}

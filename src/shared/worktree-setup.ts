/**
 * A project's worktree setup: a shell command Scop runs in each new task worktree before its
 * agent starts (Project.worktreeSetup), for what git doesn't copy: dependencies, .env files,
 * generated code. A failure doesn't stop the task; its agent is told and sets the folder up itself.
 */

/** The longest a setup may run before Scop stops it and starts the agent anyway. */
export const SETUP_TIMEOUT_MS = 15 * 60_000

export interface WorktreeSetupRequest {
  command: string
  /** The folder the worktree was made from. */
  repo: string
  worktree: { path: string; branch: string; base: string }
  /** The task's identifier, e.g. "SCP-13". */
  taskKey: string
}

export interface WorktreeSetupResult {
  ok: boolean
  /** Undefined when the command was killed or never started. */
  exitCode?: number
  /** What killed it, e.g. "SIGTERM". */
  signal?: string
  timedOut?: boolean
  /** The end of what it printed, stdout and stderr together. */
  output: string
  durationMs: number
}

/** What the setup left behind, kept on the task's worktree so its agent hears about it. */
export interface WorktreeSetup {
  command: string
  ok: boolean
  /** Why it failed ("exit 1", "timed out") and the end of its output. Only kept on failure. */
  reason?: string
  output?: string
}

/** Variables the command can use, so it needn't work out where it runs. `root` is the main checkout. */
export function setupEnv(root: string, request: WorktreeSetupRequest): Record<string, string> {
  return {
    SCOP_REPO: root,
    SCOP_WORKTREE: request.worktree.path,
    SCOP_BRANCH: request.worktree.branch,
    SCOP_BASE: request.worktree.base,
    SCOP_TASK: request.taskKey,
  }
}

/** The last lines a command printed, without colour codes or the frames of progress bars redrawn in place. */
export function outputTail(text: string, maxLines = 20): string {
  return text
    .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '')
    .split('\n')
    .map((line) => (line.split('\r').filter((frame) => frame.trim()).pop() ?? '').trimEnd())
    .filter(Boolean)
    .slice(-maxLines)
    .join('\n')
}

/** "exit 1", "timed out after 15m", or undefined when it worked. */
export function failureReason(result: WorktreeSetupResult): string | undefined {
  if (result.ok) return undefined
  if (result.timedOut) return `timed out after ${SETUP_TIMEOUT_MS / 60_000}m`
  if (result.exitCode !== undefined) return `exit ${result.exitCode}`
  return result.signal ? `stopped by ${result.signal}` : 'couldn’t run'
}

/** What the task keeps of a run: the command, whether it worked, and on failure why. */
export function setupRecord(command: string, result: WorktreeSetupResult): WorktreeSetup {
  if (result.ok) return { command, ok: true }
  return { command, ok: false, reason: failureReason(result), output: outputTail(result.output) || undefined }
}

/** The command as one short line for the thread: its first line, cut at `max` characters. */
export function commandLabel(command: string, max = 48): string {
  const lines = command.trim().split('\n')
  const first = lines[0].trim()
  const cut = first.length > max ? `${first.slice(0, max - 1).trimEnd()}…` : first
  return lines.length > 1 && cut === first ? `${cut} …` : cut
}

/** The agent's note on how its folder was set up, for the system prompt. */
export function setupNote(setup: WorktreeSetup): string {
  const command = codeBlock(setup.command)
  if (setup.ok) {
    return `When Tanomu created this worktree it ran the project's setup command, which finished without errors:\n\n${command}\n\nDon't repeat the steps it covers (installing or linking dependencies, for example); check the folder if you're unsure.`
  }
  const output = setup.output ? `\n\nIts last output:\n\n${codeBlock(setup.output)}` : ''
  return `When Tanomu created this worktree it ran the project's setup command, and it failed (${setup.reason ?? 'error'}):\n\n${command}${output}\n\nThe folder may be missing what that command sets up. Set it up yourself before you build or test (the repository's AGENTS.md or README usually says how), and mention it in your first progress note.`
}

/** A fence longer than any backtick run inside, so output with its own fences stays intact. */
function codeBlock(text: string): string {
  const longest = Math.max(2, ...(text.match(/`+/g) ?? []).map((run) => run.length))
  const fence = '`'.repeat(longest + 1)
  return `${fence}\n${text.trim()}\n${fence}`
}

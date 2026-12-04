import type { AgentCheck } from '@shared/bridge'
import type { PermissionMode } from '@shared/types'
import { codexEffortArgs } from '@shared/codex-effort'
import type { AnyEffort } from '@shared/effort'
import { codexServerArgs, type McpServer } from '@shared/connectors'
import { CommandError, run } from '../exec'
import { resolveBinary } from './claude-path'
import { MCP_SERVER_NAME } from './scop-tools'
import { agentEnv } from './shell-env'

/**
 * OpenAI's Codex CLI as a second agent runtime. `codex exec --json` streams JSONL
 * thread events (see codex-stream.ts); Scop's MCP server is passed with -c overrides,
 * so nothing is written to the user's ~/.codex/config.toml.
 */
export interface CodexRunOptions {
  /** Scop's MCP server: command, args and env, as for Claude Code's --mcp-config. */
  mcpServer: { command: string; args: string[]; env: Record<string, string> }
  /** The user's connectors, by server name. */
  connectors?: Record<string, McpServer>
  permissionMode: PermissionMode
  model?: string
  /** Codex's model_reasoning_effort; without one Codex uses config.toml's, else the model's default (see shared/codex-effort.ts). */
  effort?: AnyEffort
  resumeSessionId?: string
}

export function codexArgs(options: CodexRunOptions): string[] {
  const { command, args, env } = options.mcpServer
  const server = `mcp_servers.${MCP_SERVER_NAME}`
  return [
    'exec',
    '--json',
    '--skip-git-repo-check',
    ...sandboxArgs(options.permissionMode),
    // Runs are unattended: nobody can answer an approval prompt, so the sandbox is the boundary.
    '-c', 'approval_policy="never"',
    '-c', `${server}.command=${toml(command)}`,
    '-c', `${server}.args=${toml(args)}`,
    '-c', `${server}.env=${tomlTable(env)}`,
    ...codexServerArgs(options.connectors ?? {}),
    ...(options.model ? ['--model', options.model] : []),
    ...codexEffortArgs(options.effort),
    // The prompt comes in on stdin ("-"), like Claude Code's.
    ...(options.resumeSessionId ? ['resume', options.resumeSessionId, '-'] : ['-']),
  ]
}

/** Scop's permission modes mapped onto Codex's sandbox. */
function sandboxArgs(mode: PermissionMode): string[] {
  // Codex can't ask mid-run in exec mode, so "ask" and "auto" both keep it in the workspace sandbox.
  switch (mode) {
    case 'full':
      return ['--dangerously-bypass-approvals-and-sandbox']
    default:
      // Agents install packages and run dev servers, so the workspace sandbox keeps network access.
      return ['--sandbox', 'workspace-write', '-c', 'sandbox_workspace_write.network_access=true']
  }
}

/** Codex has no system-prompt flag in exec mode, so Scop's instructions lead the prompt. */
export function codexPrompt(systemPrompt: string, userPrompt: string): string {
  return `<scop-instructions>\n${systemPrompt}\n</scop-instructions>\n\n${userPrompt}`
}

/** JSON strings and arrays of strings are valid TOML values. */
const toml = (value: string | string[]) => JSON.stringify(value)
const tomlTable = (values: Record<string, string>) =>
  `{ ${Object.entries(values).map(([key, value]) => `${key} = ${toml(value)}`).join(', ')} }`

export const resolveCodex = (setting: string) => resolveBinary(setting)

/** Why Codex can't be found, in words: Scop installs it for the default setting; a path the user typed is theirs to fix. */
export function codexNotFoundMessage(path: string): string {
  return !path || path === 'codex' ? 'Codex isn’t installed yet. Tanomu can install it for you.' : `Codex wasn't found at "${path}".`
}

/** Whether Codex can run agents: found, and logged in. */
export async function checkCodex(codexPath: string): Promise<AgentCheck> {
  const command = await resolveCodex(codexPath)
  const env = await agentEnv()
  let version: string
  try {
    version = (await run(command, ['--version'], { env, timeoutMs: 15_000 })).split(/\s+/).at(-1) ?? ''
  } catch (error) {
    const missing = error instanceof CommandError && error.missing
    if (!missing) return { ready: false, problem: (error as Error).message }
    return { ready: false, problem: codexNotFoundMessage(codexPath), ...((!codexPath || codexPath === 'codex') && { action: 'install' as const }) }
  }
  let status: string
  try {
    status = await run(command, ['login', 'status'], { env, timeoutMs: 15_000, withStderr: true })
  } catch (error) {
    status = error instanceof CommandError ? `${error.stdout}\n${error.message}` : ''
  }
  if (!isLoggedIn(status)) {
    return { ready: false, version, action: 'signIn', problem: `Codex ${version} is installed. Sign in with ChatGPT to run agents.` }
  }
  return { ready: true, version }
}

/** `codex login status` prints "Logged in using …" or "Not logged in". */
export const isLoggedIn = (status: string) => /logged in/i.test(status) && !/not logged in/i.test(status)

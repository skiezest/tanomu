import type { SubagentDefinition } from '@shared/models'
import type { Effort } from '@shared/effort'
import { claudeCompactWindow, enabledPlugins, type FoundAddOns } from '@shared/lean-runs'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { AgentCheck } from '@shared/bridge'
import type { PermissionMode } from '@shared/types'
import { CommandError, run } from '../exec'
import { MCP_SERVER_NAME } from './scop-tools'
import { resolveClaude } from './claude-path'
import { claudeEnv, installClaude, isManagedPath, isNewer, latestClaude } from './claude-runtime'
import { agentEnv } from './shell-env'
import { signedInToClaudeAi } from './artifacts'

export type ClaudePermissionMode = 'manual' | 'acceptEdits' | 'auto' | 'bypassPermissions' | 'plan' | 'dontAsk'

/**
 * Scop's three modes in Claude Code's terms. "ask" and "auto" bring anything Claude Code would
 * ask about to the task card (via the permission prompt tool); "full" never asks.
 */
export function claudePermission(mode: PermissionMode, promptTool: string): Pick<ClaudeRunOptions, 'permissionMode' | 'permissionPromptTool'> {
  if (mode === 'full') return { permissionMode: 'bypassPermissions' }
  return { permissionMode: mode === 'ask' ? 'manual' : 'auto', permissionPromptTool: promptTool }
}

export interface ClaudeRunOptions {
  systemPrompt: string
  /** Tools to turn off on top of UNUSABLE_TOOLS, which are always off. */
  disallowedTools?: string[]
  /** Leave Artifact on, for a task with a claude.ai artifact link to read (see artifacts.ts; the run's env switches it on). */
  artifacts?: boolean
  /** Claude Code's --mcp-config JSON ({ mcpServers: { … } }). */
  mcpConfig: object
  /** More --mcp-config, as a file: the user's connectors, whose tokens must not show in the process list. */
  mcpConfigFile?: string
  /** MCP servers whose tools run without asking, besides Scop's own. */
  allowedServers?: string[]
  /** Claude Code's own mode name (see permissionArgs for Scop's three). */
  permissionMode: ClaudePermissionMode
  /** Claude Code asks this MCP tool instead of a terminal prompt (see permissions.ts). */
  permissionPromptTool?: string
  model?: string
  /** Claude Code's --effort. Scop always gives one for a model that takes it (see shared/effort.ts). */
  effort?: Effort
  /** Extra subagents the run can spawn (Claude Code's --agents), such as one per model. */
  agents?: Record<string, SubagentDefinition>
  /** Claude Code's --settings for this run only, on top of the user's (see taskRunSettings). */
  settings?: Record<string, unknown>
  /** Compact the conversation once it reaches this many tokens (Claude Code's --autocompact). */
  compactWindow?: number
  resumeSessionId?: string
  /** Resume into a new session id, leaving the original as it was (an imported session's first Scop turn). */
  forkSession?: boolean
  /** Folders outside the working directory the agent may read (linked mind maps). */
  addDirs?: string[]
  /** Read user messages as stream-json on stdin while running, so follow-ups reach the live session. */
  messages?: boolean
}

/**
 * Claude Code tools that can't do their job in a run Scop drives. They are turned off for every
 * run, because each tool's definition rides along on every request: Artifact alone is about 10K
 * tokens when Claude Code switches it on, re-read on every call of every agent.
 * - AskUserQuestion: a headless run can't show the picker; agents ask through Scop, which can.
 * - Artifact: renders in Claude's own apps, not in Scop; agents attach results with the scop tools.
 *   A task with a claude.ai artifact link to read is the exception: its run keeps it (see artifacts.ts).
 * - ScheduleWakeup: paces /loop, but a Scop run ends once it is idle, so the wakeup never fires.
 * - ShareOnboardingGuide, SendFeedback: upload to Anthropic's services; never part of a task.
 */
export const UNUSABLE_TOOLS = ['AskUserQuestion', 'Artifact', 'ScheduleWakeup', 'ShareOnboardingGuide', 'SendFeedback']

/**
 * Arguments for a headless Claude Code run. The prompt itself goes in on stdin,
 * which avoids argv parsing surprises (a prompt starting with "-") and size limits.
 */
export function claudeArgs(options: ClaudeRunOptions): string[] {
  return [
    '-p',
    '--output-format', 'stream-json',
    // Input stays open, so follow-ups reach the running session (see claudeMessage).
    ...(options.messages ? ['--input-format', 'stream-json'] : []),
    '--verbose',
    '--permission-mode', options.permissionMode,
    ...(options.permissionPromptTool ? ['--permission-prompt-tool', options.permissionPromptTool] : []),
    '--append-system-prompt', options.systemPrompt,
    '--mcp-config', JSON.stringify(options.mcpConfig), ...(options.mcpConfigFile ? [options.mcpConfigFile] : []),
    // Scop's own tools are always allowed, so the agent can report back in every permission mode.
    '--allowedTools', [MCP_SERVER_NAME, ...(options.allowedServers ?? [])].map((server) => `mcp__${server}`).join(','),
    '--disallowedTools', [...new Set([...offTools(options.artifacts), ...(options.disallowedTools ?? [])])].join(','),
    ...(options.model ? ['--model', options.model] : []),
    ...(options.effort ? ['--effort', options.effort] : []),
    ...(options.agents ? ['--agents', JSON.stringify(options.agents)] : []),
    ...(options.settings ? ['--settings', JSON.stringify(options.settings)] : []),
    ...(options.compactWindow ? ['--autocompact', String(options.compactWindow)] : []),
    ...(options.resumeSessionId ? ['--resume', options.resumeSessionId, ...(options.forkSession ? ['--fork-session'] : [])] : []),
    ...(options.addDirs ?? []).flatMap((dir) => ['--add-dir', dir]),
  ]
}

/** The always-off tools for a run, with Artifact back on when it has an artifact to read. */
function offTools(artifacts: boolean | undefined): string[] {
  return artifacts ? UNUSABLE_TOOLS.filter((tool) => tool !== 'Artifact') : UNUSABLE_TOOLS
}

/**
 * The environment for a run Scop gives an effort. Claude Code lets CLAUDE_CODE_EFFORT_LEVEL beat
 * --effort (checked with 2.1.327), so the run carries Scop's level there too; otherwise a level
 * set in the user's shell would quietly win over the model menu.
 */
export function effortEnv(env: NodeJS.ProcessEnv, effort: Effort | undefined): NodeJS.ProcessEnv {
  return effort ? { ...env, CLAUDE_CODE_EFFORT_LEVEL: effort } : env
}

/** One user message on Claude Code's stream-json input. */
export function claudeMessage(text: string): string {
  return `${JSON.stringify({ type: 'user', message: { role: 'user', content: text } })}\n`
}

export function notFoundMessage(claudePath: string): string {
  return claudePath === 'claude' || !claudePath
    ? 'Claude Code isn’t installed yet. Tanomu can install it for you, about 90 MB.'
    : `Claude Code wasn't found at "${claudePath}".`
}

/** Turns Claude Code's environment into the one for a Claude account (see accounts.ts); none is Main. */
export type WithAccount = (env: NodeJS.ProcessEnv) => Promise<NodeJS.ProcessEnv>
const asIs: WithAccount = async (env) => env

/** Whether Claude Code can run agents: found, and signed in to a Claude account. Says what would fix it. */
export async function checkClaude(claudePath: string, withAccount: WithAccount = asIs): Promise<AgentCheck> {
  const command = await resolveClaude(claudePath)
  const env = await withAccount(claudeEnv(command, await agentEnv()))
  const managed = isManagedPath(command)
  let version: string
  try {
    version = (await run(command, ['--version'], { env, timeoutMs: 15_000 })).split(/\s+/)[0]
  } catch (error) {
    if (!(error instanceof CommandError && error.missing)) return { ready: false, problem: (error as Error).message, action: 'install' }
    return { ready: false, problem: notFoundMessage(claudePath), action: 'install' }
  }

  const [update, signedIn] = await Promise.all([managed ? availableUpdate(version) : undefined, isSignedIn(command, env)])
  if (signedIn === false) {
    return { ready: false, version, managed, update, action: 'signIn', problem: `Claude Code ${version} is installed. Sign in with your Claude account to run agents.` }
  }
  return { ready: true, version, managed, update }
}

/** What a task run inherits from the user's Claude Code and the codebase: their plugins, and how late Claude Code compacts. */
export async function readRunSetup(env: NodeJS.ProcessEnv, cwd: string, model: string): Promise<FoundAddOns & { compactWindow?: number }> {
  const [user, shared, local] = await Promise.all([readUserSettings(env), readJson(join(cwd, '.claude', 'settings.json')), readJson(join(cwd, '.claude', 'settings.local.json'))])
  return {
    userPlugins: enabledPlugins(user),
    codebasePlugins: [...new Set([...enabledPlugins(shared), ...enabledPlugins(local)])],
    compactWindow: claudeCompactWindow(user, model),
  }
}

const readUserSettings = (env: NodeJS.ProcessEnv) => readJson(join(env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), 'settings.json'))

/** A missing or half-written file means nothing set, like Claude Code itself treats it. */
function readJson(file: string): Promise<unknown> {
  return readFile(file, 'utf8')
    .then((text) => JSON.parse(text) as unknown)
    .catch(() => undefined)
}

async function availableUpdate(installed: string): Promise<string | undefined> {
  try {
    const latest = await latestClaude()
    return isNewer(latest.version, installed) ? latest.version : undefined
  } catch {
    return undefined // Offline: no update to offer.
  }
}

let signingIn: Promise<AgentCheck> | undefined

/**
 * Signs Claude Code in through Anthropic's own page: `claude auth login --claudeai` opens the
 * browser and exits once the sign-in completes. The CLI stores the credentials, not Scop.
 */
export function signInClaude(claudePath: string, withAccount: WithAccount = asIs): Promise<AgentCheck> {
  signingIn ??= (async () => {
    const command = await resolveClaude(claudePath)
    const env = await withAccount(claudeEnv(command, await agentEnv()))
    try {
      await run(command, ['auth', 'login', '--claudeai'], { env, timeoutMs: 10 * 60_000 })
    } catch (error) {
      const check = await checkClaude(claudePath, withAccount)
      return check.ready ? check : { ...check, problem: `Sign-in didn't finish: ${(error as Error).message}` }
    }
    return checkClaude(claudePath, withAccount)
  })().finally(() => (signingIn = undefined))
  return signingIn
}

let installing: Promise<AgentCheck> | undefined

/** Installs (or updates) Scop's own copy of Claude Code, then checks it. */
export function installClaudeCode(claudePath: string, withAccount: WithAccount = asIs): Promise<AgentCheck> {
  installing ??= installClaude()
    .then(() => checkClaude(claudePath, withAccount))
    .catch((error: Error) => ({ ready: false, problem: error.message, action: 'install' as const }))
    .finally(() => (installing = undefined))
  return installing
}

/** `claude auth status` reports JSON with loggedIn; undefined when this version can't say. */
async function isSignedIn(command: string, env: NodeJS.ProcessEnv): Promise<boolean | undefined> {
  const output = await authStatus(command, env)
  return output === undefined ? undefined : parseLoggedIn(output)
}

/** Whether Claude Code is signed in with a claude.ai account, which reading artifacts needs; undefined when it can't say. */
export async function isOnClaudeAi(command: string, env: NodeJS.ProcessEnv): Promise<boolean | undefined> {
  const output = await authStatus(command, env)
  return output === undefined ? undefined : signedInToClaudeAi(output)
}

async function authStatus(command: string, env: NodeJS.ProcessEnv): Promise<string | undefined> {
  try {
    return await run(command, ['auth', 'status'], { env, timeoutMs: 15_000 })
  } catch (error) {
    return error instanceof CommandError ? error.stdout : undefined
  }
}

export function parseLoggedIn(output: string): boolean | undefined {
  const json = output.slice(output.indexOf('{'), output.lastIndexOf('}') + 1)
  try {
    const value = (JSON.parse(json) as { loggedIn?: unknown }).loggedIn
    return typeof value === 'boolean' ? value : undefined
  } catch {
    return undefined
  }
}

import { mkdir } from 'node:fs/promises'
import { parseClaudeAiList, type ClaudeAiConnector, type ClaudeAiPick, type ClaudeAiStatus, type ConnectorProjects, usedIn } from '@shared/connectors'
import { claudeEnv } from '../agent/claude-runtime'
import { resolveClaude } from '../agent/claude-path'
import { agentEnv } from '../agent/shell-env'
import { CommandError, run } from '../exec'
import { JsonFile } from '../json-file'
import { userDataPath } from '../paths'

/**
 * The connectors the user signed into on claude.ai. Claude Code fetches them for the account and
 * reaches them through Anthropic's proxy; Scop only reads the list (`claude mcp list`) and records
 * which projects use each one. No credential passes through Scop.
 */

interface Stored {
  connectors: Omit<ClaudeAiConnector, 'projects'>[]
  checkedAt?: string
  problem?: string
  /** By claude.ai name. A connector with no entry is used nowhere. */
  uses: Record<string, ConnectorProjects>
}

/** Claude Code health-checks every server while listing them, which can take a while. */
const LIST_TIMEOUT_MS = 120_000
/** The list is read again when Settings opens and it is older than this. */
const STALE_MS = 10 * 60_000

const file = new JsonFile<Stored>(userDataPath('claude-ai-connectors.json'))
const read = async (): Promise<Stored> => (await file.read().catch(() => null)) ?? { connectors: [], uses: {} }

let checking: Promise<void> | undefined

export async function claudeAiStatus(): Promise<ClaudeAiStatus> {
  const stored = await read()
  return {
    connectors: stored.connectors.map((entry) => ({ ...entry, projects: stored.uses[entry.name] ?? [] })),
    checkedAt: stored.checkedAt,
    problem: stored.problem,
    checking: !!checking,
  }
}

/** Reads the account's list again, in the background; claudeAiStatus says `checking` until it's done. Resolves when it is. */
export function refreshClaudeAi(claudePath: string, onlyIfStale = false): Promise<void> {
  if (checking) return checking
  checking = (async () => {
    const stored = await read()
    if (onlyIfStale && stored.checkedAt && Date.now() - Date.parse(stored.checkedAt) < STALE_MS) return
    const result = await list(claudePath)
    const latest = await read()
    await file.write({ ...latest, ...result, checkedAt: new Date().toISOString() })
  })()
    .catch(() => undefined)
    .finally(() => (checking = undefined))
  return checking
}

async function list(claudePath: string): Promise<Pick<Stored, 'connectors' | 'problem'>> {
  let output: string
  try {
    const command = await resolveClaude(claudePath)
    // An empty folder, so no codebase's .mcp.json is listed (or asks to be approved).
    const cwd = userDataPath('claude-ai-list')
    await mkdir(cwd, { recursive: true })
    output = await run(command, ['mcp', 'list'], { cwd, env: claudeEnv(command, await agentEnv()), timeoutMs: LIST_TIMEOUT_MS })
  } catch (error) {
    if (error instanceof CommandError && error.stdout) output = error.stdout
    else return { connectors: (await read()).connectors, problem: 'Tanomu couldn’t ask Claude Code for your claude.ai connectors.' }
  }
  const connectors = parseClaudeAiList(output)
  return { connectors, problem: connectors.length || /claude\.ai/i.test(output) ? undefined : 'No claude.ai connectors yet. Connect one on claude.ai, or sign Claude Code in with your claude.ai account.' }
}

export async function setClaudeAiProjects(name: string, projects: ConnectorProjects): Promise<void> {
  const stored = await read()
  await file.write({ ...stored, uses: { ...stored.uses, [name]: projects } })
}

/** The claude.ai connectors a run in this project gets, out of all the account has. */
export async function claudeAiPick(projectId: string | undefined): Promise<ClaudeAiPick> {
  const stored = await read()
  const all = stored.connectors.map((entry) => entry.name)
  return { all, use: all.filter((name) => usedIn(stored.uses[name], projectId)) }
}

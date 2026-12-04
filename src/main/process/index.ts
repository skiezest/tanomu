import type { ColumnSuggestion } from '@shared/process'
import { parseSuggestions } from '@shared/process'
import type { Settings, Status } from '@shared/types'
import { activeAccount } from '@shared/accounts'
import { createHash } from 'node:crypto'
import { DEFAULT_CLAUDE_MODEL, resolveModel } from '@shared/models'
import { runEffort } from '@shared/effort'
import { claudeEnv } from '../agent/claude-runtime'
import { accountEnv } from '../agent/accounts'
import { effortEnv } from '../agent/claude-cli'
import { resolveClaude } from '../agent/claude-path'
import { agentEnv } from '../agent/shell-env'
import { run } from '../exec'
import { JsonFile } from '../json-file'
import { scanSkills } from '../maps/skills'
import { userDataPath } from '../paths'
import { buildProcessPrompt } from './prompt'

/** Reading a big repo's skills takes a few minutes at most. */
const SCAN_TIMEOUT_MS = 8 * 60_000
/** Reading is all the scan does. */
const READ_TOOLS = ['Read', 'Glob', 'Grep']
const OFF_TOOLS = ['Bash', 'Edit', 'MultiEdit', 'Write', 'NotebookEdit', 'Task', 'Agent', 'WebFetch', 'WebSearch']

interface CacheEntry {
  /** Hash of the repo's instruction and skill files when the scan ran. */
  hash: string
  suggestions: ColumnSuggestion[]
  scannedAt: string
}

/**
 * Turns a codebase's own process (AGENTS.md / CLAUDE.md and its skills) into
 * checkpoint columns for the board. A read-only Claude Code run reads the files;
 * the answer is cached until those files change, so the scan runs once per
 * change to the process, not once per board visit.
 */
export function createProcessService(settings: () => { claudePath: string; model?: string; effort?: string } & Pick<Settings, 'accounts' | 'activeAccountId'>) {
  const cache = new JsonFile<Record<string, CacheEntry>>(userDataPath('process-columns.json'))
  const inFlight = new Map<string, Promise<ColumnSuggestion[]>>()

  async function suggest(repo: string, columns: Pick<Status, 'name' | 'instructions'>[], refresh = false): Promise<ColumnSuggestion[]> {
    const files = await scanSkills(repo)
    if (files.length === 0) return []
    const hash = createHash('sha1')
      .update(files.map((f) => `${f.path}\0${f.content}`).join('\0'))
      .digest('hex')
    const entries = (await cache.read()) ?? {}
    if (!refresh && entries[repo]?.hash === hash) return entries[repo].suggestions

    const key = `${repo}\0${hash}`
    let pending = inFlight.get(key)
    if (!pending) {
      pending = scan(repo, files.map((f) => f.path), columns)
        .then(async (suggestions) => {
          const latest = (await cache.read()) ?? {}
          await cache.write({ ...latest, [repo]: { hash, suggestions, scannedAt: new Date().toISOString() } })
          return suggestions
        })
        .finally(() => inFlight.delete(key))
      inFlight.set(key, pending)
    }
    return pending
  }

  async function scan(repo: string, paths: string[], columns: Pick<Status, 'name' | 'instructions'>[]): Promise<ColumnSuggestion[]> {
    const { claudePath, model, effort: setting, accounts, activeAccountId } = settings()
    const claude = await resolveClaude(claudePath)
    // Like a task, the scan runs at Settings' effort (else High), never at whatever Claude Code or the shell has.
    const effort = runEffort(resolveModel('claude', undefined, model) ?? DEFAULT_CLAUDE_MODEL, setting)
    const args = [
      '-p',
      buildProcessPrompt(paths, columns),
      '--output-format',
      'json',
      '--permission-mode',
      'dontAsk',
      '--allowedTools',
      READ_TOOLS.join(','),
      '--disallowedTools',
      OFF_TOOLS.join(','),
      ...(model ? ['--model', model] : []),
      ...(effort ? ['--effort', effort] : []),
    ]
    const env = await accountEnv(activeAccount({ accounts, activeAccountId }).id, effortEnv(claudeEnv(claude, await agentEnv()), effort))
    const output = await run(claude, args, { cwd: repo, env, timeoutMs: SCAN_TIMEOUT_MS })
    const result = JSON.parse(output.slice(output.indexOf('{'))) as { result?: string; is_error?: boolean }
    if (result.is_error || typeof result.result !== 'string') throw new Error(result.result || 'The process scan failed.')
    return parseSuggestions(result.result)
  }

  return { suggest }
}

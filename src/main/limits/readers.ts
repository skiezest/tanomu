import { tmpdir } from 'node:os'
import { log } from '../shipping/log'
import { CommandError, run } from '../exec'
import { resolveClaude } from '../agent/claude-path'
import { claudeEnv } from '../agent/claude-runtime'
import { resolveCodex } from '../agent/codex-cli'
import { agentEnv } from '../agent/shell-env'
import { accountEnv } from '../agent/accounts'
import { claudeUsageAbsent, codexLimitsAbsent, parseClaudeUsage, readCodexSnapshot, } from '@shared/limits'
import { readCodexRateLimits } from './codex'
import type { Reading } from './service'

const READ_TIMEOUT_MS = 30_000

interface Paths {
  claudePath: string
  codexPath: string
}

/**
 * Reads each provider's limits through its own CLI: Claude's on one account (its own config folder, Settings ›
 * Accounts). Scop never reads any account's token: the CLIs do.
 */
export function cliReaders(paths: () => Paths): { claude: (account: string) => Promise<Reading>; codex: () => Promise<Reading> } {
  return {
    async claude(account) {
      try {
        const command = await resolveClaude(paths().claudePath)
        // `/usage` is a local command: no model call. No hooks, no saved session, run outside any project.
        const output = await run(
          command,
          ['-p', '/usage', '--output-format', 'json', '--no-session-persistence', '--settings', JSON.stringify({ disableAllHooks: true })],
          { env: await accountEnv(account, claudeEnv(command, await agentEnv())), cwd: tmpdir(), timeoutMs: READ_TIMEOUT_MS },
        )
        const result = String((JSON.parse(output) as { result?: unknown }).result ?? '')
        const windows = parseClaudeUsage(result, Date.now())
        if (windows.length) return { state: 'ok', windows }
        if (claudeUsageAbsent(result)) return { state: 'absent' }
        return { state: 'unreadable', reason: "Claude Code didn't report its plan limits." }
      } catch (error) {
        if (error instanceof CommandError && error.missing) return { state: 'absent' }
        // Claude Code says "Not logged in" on stdout and exits 1.
        const said = error instanceof CommandError ? `${error.stdout}\n${error.message}` : String(error)
        if (claudeUsageAbsent(said)) return { state: 'absent' }
        log.warn(`[limits] couldn't read Claude's usage: ${(error as Error).message}`)
        return { state: 'unreadable', reason: "Couldn't read Claude's usage just now." }
      }
    },
    async codex() {
      try {
        const command = await resolveCodex(paths().codexPath)
        const { windows, limited } = readCodexSnapshot(await readCodexRateLimits(command, await agentEnv(), READ_TIMEOUT_MS))
        if (windows.length) return { state: 'ok', windows, limited }
        return { state: 'unreadable', reason: "Codex didn't report its plan limits." }
      } catch (error) {
        const message = (error as Error).message
        if ((error as NodeJS.ErrnoException).code === 'ENOENT' || codexLimitsAbsent(message)) return { state: 'absent' }
        log.warn(`[limits] couldn't read Codex's usage: ${message}`)
        return { state: 'unreadable', reason: "Couldn't read Codex's usage just now." }
      }
    },
  }
}

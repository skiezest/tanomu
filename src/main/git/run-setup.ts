import { spawn } from 'node:child_process'
import { SETUP_TIMEOUT_MS, setupEnv, type WorktreeSetupRequest, type WorktreeSetupResult } from '@shared/worktree-setup'
import { agentEnv } from '../agent/shell-env'
import { run } from '../exec'

/** Enough of the output to show its end; a long install prints far more. */
const KEEP_CHARS = 64 * 1024

/**
 * Runs a project's setup command in a new worktree, with the user's shell and login PATH (as agents
 * get) plus SCOP_* variables. No stdin, so a command that prompts fails instead of hanging. It runs in
 * its own process group, so a timeout stops what it started (an npm install's children) too.
 */
export async function runWorktreeSetup(request: WorktreeSetupRequest, timeoutMs = SETUP_TIMEOUT_MS): Promise<WorktreeSetupResult> {
  const root = await run('git', ['rev-parse', '--show-toplevel'], { cwd: request.repo }).catch(() => request.repo)
  const env = { ...(await agentEnv()), ...setupEnv(root, request) }
  const shell = process.env.SHELL || '/bin/zsh'
  const started = Date.now()

  return new Promise((resolve) => {
    let output = ''
    let timedOut = false
    const child = spawn(shell, ['-c', request.command], { cwd: request.worktree.path, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] })
    const collect = (chunk: Buffer) => {
      output = (output + chunk.toString()).slice(-KEEP_CHARS)
    }
    child.stdout.on('data', collect)
    child.stderr.on('data', collect)

    const stop = (signal: NodeJS.Signals) => {
      try {
        if (child.pid) process.kill(-child.pid, signal)
      } catch {
        // Already gone.
      }
    }
    let kill: NodeJS.Timeout | undefined
    const timer = setTimeout(() => {
      timedOut = true
      stop('SIGTERM')
      kill = setTimeout(() => stop('SIGKILL'), 5000).unref()
    }, timeoutMs)

    let settled = false
    const finish = (result: Omit<WorktreeSetupResult, 'durationMs'>) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      clearTimeout(kill)
      resolve({ ...result, durationMs: Date.now() - started })
    }
    const exited = (code: number | null, signal: NodeJS.Signals | null) =>
      finish({ ok: code === 0 && !timedOut, exitCode: code ?? undefined, signal: signal ?? undefined, timedOut: timedOut || undefined, output })
    child.on('error', (error) => finish({ ok: false, output: error.message }))
    child.on('close', exited)
    // Output closes after the exit, unless something the command left running in the background holds it open.
    child.on('exit', (code, signal) => setTimeout(() => exited(code, signal), 1000).unref())
  })
}

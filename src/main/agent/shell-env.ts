import { run } from '../exec'

const MARKER = '__SCOP_PATH__'
let loginPath: Promise<string> | undefined

/**
 * The environment for agent processes. Apps launched from the macOS Dock get a
 * minimal PATH, so the user's tools (claude, node, xcodebuild helpers) are found
 * by asking their login shell for its PATH once.
 *
 * ANTHROPIC_API_KEY is removed on purpose: with it set, Claude Code bills the API
 * key instead of using the user's signed-in subscription.
 */
export async function agentEnv(): Promise<NodeJS.ProcessEnv> {
  loginPath ??= readLoginShellPath()
  const env: NodeJS.ProcessEnv = { ...process.env, PATH: await loginPath }
  delete env.ANTHROPIC_API_KEY
  return env
}

async function readLoginShellPath(): Promise<string> {
  const fallback = process.env.PATH ?? ''
  if (process.platform !== 'darwin') return fallback
  try {
    // Markers fence the value off from anything the shell's rc files print.
    const shell = process.env.SHELL || '/bin/zsh'
    const output = await run(shell, ['-ilc', `printf '${MARKER}%s${MARKER}' "$PATH"`], { timeoutMs: 5000 })
    return output.split(MARKER)[1] || fallback
  } catch {
    return fallback
  }
}

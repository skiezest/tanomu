import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { tmpdir } from 'node:os'

/**
 * Asks Codex for its plan's rate limits: `codex app-server` speaks JSON-RPC over stdio, and `account/rateLimits/read`
 * answers with the ChatGPT plan's windows (codex 0.139). The server is started for the one question and stopped.
 * Rejects with Codex's own message ("codex account authentication required…" when not signed in).
 */
export function readCodexRateLimits(command: string, env: NodeJS.ProcessEnv, timeoutMs: number): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, ['app-server'], { cwd: tmpdir(), env, stdio: ['pipe', 'pipe', 'ignore'] })
    let settled = false
    const finish = (error: Error | undefined, value?: unknown) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      child.stdin.end()
      child.kill()
      if (error) reject(error)
      else resolve(value)
    }
    const timer = setTimeout(() => finish(new Error('Codex took too long to answer.')), timeoutMs)
    child.on('error', (error) => finish(error))
    child.on('exit', () => finish(new Error('Codex stopped before answering.')))
    child.stdin.on('error', () => undefined)
    createInterface({ input: child.stdout }).on('line', (line) => {
      let message: { id?: unknown; result?: { rateLimits?: unknown }; error?: { message?: string } }
      try {
        message = JSON.parse(line)
      } catch {
        return
      }
      if (message.id === 1 && message.error) finish(new Error(message.error.message ?? 'Codex refused to start.'))
      if (message.id !== 2) return
      if (message.error) finish(new Error(message.error.message ?? "Codex couldn't read its rate limits."))
      else finish(undefined, message.result?.rateLimits)
    })
    const send = (message: object) => child.stdin.write(`${JSON.stringify(message)}\n`)
    send({ id: 1, method: 'initialize', params: { clientInfo: { name: 'tanomu', title: 'Tanomu', version: '1' }, capabilities: null } })
    send({ method: 'initialized' })
    send({ id: 2, method: 'account/rateLimits/read' })
  })
}

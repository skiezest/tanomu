import type { VoiceEvent, VoiceStart } from '@shared/bridge'
import { app } from 'electron'
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import type { AreaHandlers } from '../ipc-contract'
import { parseHelperLine } from './lines'

/** How long the helper gets to deliver its last words after stdin closes, before SIGTERM. */
const STOP_GRACE_MS = 2000
/** First-run permission prompts wait on the user, so `ready` can take a while. */
const READY_TIMEOUT_MS = 60_000
const STDERR_TAIL_CHARS = 2000

/** The native helper: built into resources/bin in development, shipped in Contents/Resources/bin. */
export function dictateHelperPath(): string {
  const dir = app.isPackaged ? join(process.resourcesPath, 'bin') : join(app.getAppPath(), 'resources', 'bin')
  return join(dir, 'scop-dictate')
}

interface Session {
  id: number
  child: ChildProcessWithoutNullStreams
}

/**
 * Dictation on macOS through Apple's on-device speech recognition. Each session
 * runs the scop-dictate helper, which streams JSON lines; they become VoiceEvents.
 */
export function createVoiceService(emit: (event: VoiceEvent) => void) {
  let current: Session | undefined
  let nextId = 1

  function start(options?: { locale?: string }): Promise<VoiceStart> {
    if (process.platform !== 'darwin') return Promise.resolve({ ok: false, problem: 'Dictation needs macOS.' })
    const helper = dictateHelperPath()
    if (!existsSync(helper)) {
      return Promise.resolve({ ok: false, problem: 'The dictation helper isn’t built. Run “npm run build:dictate”, then try again.' })
    }
    kill()

    const id = nextId++
    const child = spawn(helper, options?.locale ? [options.locale] : [], { stdio: ['pipe', 'pipe', 'pipe'] })
    const session: Session = { id, child }
    current = session
    let stderr = ''
    child.stderr.on('data', (chunk: Buffer) => (stderr = (stderr + chunk.toString()).slice(-STDERR_TAIL_CHARS)))
    // Closing stdin is how a session is asked to stop; a helper that already exited must not crash main.
    child.stdin.on('error', () => undefined)

    return new Promise((resolve) => {
      let ready = false
      const settle = (result: VoiceStart) => {
        if (ready) return
        ready = true
        clearTimeout(timer)
        resolve(result)
      }
      const timer = setTimeout(() => {
        settle({ ok: false, problem: 'The microphone did not start in time.' })
        stopSession(session)
      }, READY_TIMEOUT_MS)

      createInterface({ input: child.stdout }).on('line', (line) => {
        const message = parseHelperLine(line)
        if (!message || current !== session) return
        if (message.type === 'ready') settle({ ok: true, session: id })
        else if (message.type === 'error' && !ready) settle({ ok: false, problem: message.message })
        else if (message.type === 'error') emit({ type: 'error', session: id, message: message.message })
        else if (message.type === 'level') emit({ type: 'level', session: id, level: message.level })
        else emit({ type: message.type, session: id, text: message.text })
      })

      child.on('error', (error) => settle({ ok: false, problem: `Couldn't start dictation: ${error.message}` }))
      child.on('exit', (code, signal) => {
        const problem = stderr.trim().split('\n').pop() || `Dictation exited (${signal ?? code}).`
        settle({ ok: false, problem })
        if (current === session) {
          current = undefined
          emit({ type: 'end', session: id })
        }
      })
    })
  }

  /** Asks a session to finish: it flushes its last words, then exits; SIGTERM if it lingers. */
  function stopSession(session: Session) {
    const { child } = session
    if (child.exitCode !== null || child.signalCode !== null) return
    child.stdin.end()
    const timer = setTimeout(() => child.kill('SIGTERM'), STOP_GRACE_MS)
    child.once('exit', () => clearTimeout(timer))
  }

  /** Drops the current session at once; its remaining output is ignored. */
  function kill() {
    if (!current) return
    const { id, child } = current
    current = undefined
    child.kill('SIGTERM')
    emit({ type: 'end', session: id })
  }

  const handlers: AreaHandlers<'voice'> = {
    start,
    async stop() {
      if (current) stopSession(current)
    },
  }

  return { handlers, shutdown: kill }
}

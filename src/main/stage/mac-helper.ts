import { app } from 'electron'
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

/** The bundled helper: built into resources/bin in development, shipped in Contents/Resources/bin. */
export function windowHelperPath(): string {
  const dir = app.isPackaged ? join(process.resourcesPath, 'bin') : join(app.getAppPath(), 'resources', 'bin')
  return join(dir, 'Tanomu Window Control.app', 'Contents', 'MacOS', 'scop-window')
}

const STARTUP_MS = 10_000
/** Foreground input waits up to 12s for the user to pause, so input gets longer than captures. */
const INPUT_TIMEOUT_MS = 30_000

interface Waiting {
  resolve(value: unknown): void
  reject(error: Error): void
  timer: ReturnType<typeof setTimeout>
}

/**
 * Talks to Scop Window Control (src/native/scop-window.swift) over stdio: one JSON
 * request per line, one reply per line with the same id. Started on first use and
 * again if it exits; stopped with the app.
 */
export class WindowHelper {
  private child: ChildProcessWithoutNullStreams | undefined
  private ready: Promise<void> | undefined
  private readonly waiting = new Map<number, Waiting>()
  private nextId = 1

  async call<T>(cmd: string, args: Record<string, unknown> = {}, timeoutMs = INPUT_TIMEOUT_MS): Promise<T> {
    await this.start()
    const id = this.nextId++
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiting.delete(id)
        reject(new Error(`Tanomu Window Control didn't answer "${cmd}" in time.`))
      }, timeoutMs)
      this.waiting.set(id, { resolve: resolve as (value: unknown) => void, reject, timer })
      this.child!.stdin.write(`${JSON.stringify({ id, cmd, ...args })}\n`)
    })
  }

  stop(): void {
    this.child?.stdin.end()
    this.child?.kill()
    this.child = undefined
    this.ready = undefined
  }

  private start(): Promise<void> {
    if (this.ready) return this.ready
    if (process.platform !== 'darwin') return Promise.reject(new Error('Mac window control needs macOS.'))
    const path = windowHelperPath()
    if (!existsSync(path)) return Promise.reject(new Error('Tanomu Window Control is missing from this build. Run “npm run build:window” and restart Tanomu.'))

    const child = spawn(path, [], { stdio: ['pipe', 'pipe', 'pipe'] })
    this.child = child
    this.ready = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Tanomu Window Control did not start.')), STARTUP_MS)
      createInterface({ input: child.stdout }).on('line', (line) => {
        const message = parse(line)
        if (!message) return
        if (message.ready) {
          clearTimeout(timer)
          resolve()
          return
        }
        const waiter = typeof message.id === 'number' ? this.waiting.get(message.id) : undefined
        if (!waiter) return
        this.waiting.delete(message.id as number)
        clearTimeout(waiter.timer)
        if (message.ok) waiter.resolve(message.result)
        else waiter.reject(new Error(typeof message.error === 'string' ? message.error : 'Tanomu Window Control failed.'))
      })
      child.stderr.resume()
      child.on('error', (error) => {
        clearTimeout(timer)
        reject(error)
      })
      child.on('exit', () => {
        clearTimeout(timer)
        reject(new Error('Tanomu Window Control stopped.'))
        if (this.child === child) {
          this.child = undefined
          this.ready = undefined
        }
        for (const [id, waiter] of this.waiting) {
          clearTimeout(waiter.timer)
          waiter.reject(new Error('Tanomu Window Control stopped. Try again.'))
          this.waiting.delete(id)
        }
      })
    })
    this.ready.catch(() => undefined)
    return this.ready
  }
}

function parse(line: string): Record<string, unknown> | undefined {
  try {
    const value = JSON.parse(line) as unknown
    return value && typeof value === 'object' ? (value as Record<string, unknown>) : undefined
  } catch {
    return undefined
  }
}

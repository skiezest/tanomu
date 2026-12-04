import { app } from 'electron'
import { appendFileSync, mkdirSync, renameSync, statSync } from 'node:fs'
import { join } from 'node:path'

/*
 * Scop's own log, in ~/Library/Logs/<app name>/main.log. It stays on the Mac: nothing
 * is sent anywhere. "Help › Show Logs" reveals the folder so a user can attach it to
 * a bug report. Writes are synchronous so the line about a crash lands before it.
 */

const MAX_BYTES = 5 * 1024 * 1024

let file: string | undefined

function logFile(): string {
  if (!file) {
    const dir = app.getPath('logs')
    mkdirSync(dir, { recursive: true })
    file = join(dir, 'main.log')
  }
  return file
}

export function logsFolder(): string {
  return app.getPath('logs')
}

function write(level: 'info' | 'warn' | 'error', parts: unknown[]): void {
  const line = `${new Date().toISOString()} [${level}] ${parts.map(format).join(' ')}\n`
  try {
    const path = logFile()
    rotate(path)
    appendFileSync(path, line)
  } catch {
    // Logging must never be the thing that breaks the app.
  }
  if (!app.isPackaged) (level === 'info' ? console.log : console[level])(line.trimEnd())
}

function rotate(path: string): void {
  try {
    if (statSync(path).size > MAX_BYTES) renameSync(path, path.replace(/\.log$/, '.old.log'))
  } catch {
    // No file yet.
  }
}

function format(value: unknown): string {
  if (value instanceof Error) return value.stack ?? `${value.name}: ${value.message}`
  if (typeof value === 'string') return value
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}

export const log = {
  info: (...parts: unknown[]) => write('info', parts),
  warn: (...parts: unknown[]) => write('warn', parts),
  error: (...parts: unknown[]) => write('error', parts),
}

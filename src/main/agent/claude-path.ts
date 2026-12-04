import { constants } from 'node:fs'
import { access, readdir, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { delimiter, isAbsolute, join } from 'node:path'
import { managedClaude } from './claude-runtime'
import { agentEnv } from './shell-env'

const cached = new Map<string, Promise<string>>()

/**
 * The Claude Code binary to run. An explicit path from Settings wins. With the
 * default ("claude"), Scop's own installed copy comes next (see claude-runtime.ts),
 * then the login-shell PATH and the usual install spots.
 * The Claude desktop app's built-in copy is deliberately not used: it signs in
 * through the app and fails on its own (see checkClaude for how that's reported).
 * Falls back to the bare setting, so a miss still produces the "not found" message.
 */
export async function resolveClaude(setting: string): Promise<string> {
  if (!(isAbsolute(setting) || setting.includes('/'))) {
    const managed = await managedClaude()
    if (managed) return managed.executable
  }
  return resolveBinary(setting, [join(homedir(), '.claude', 'local', 'claude')])
}

/** Finds a CLI by name on the login-shell PATH and the usual install folders (Codex uses this too). */
export function resolveBinary(setting: string, extra: string[] = []): Promise<string> {
  const key = `${setting}\0${extra.join('\0')}`
  if (!cached.has(key)) cached.set(key, find(setting, extra))
  return cached.get(key)!
}

async function find(setting: string, extra: string[]): Promise<string> {
  if (isAbsolute(setting) || setting.includes('/')) return setting
  const { PATH = '' } = await agentEnv()
  const home = homedir()
  const candidates = [
    ...PATH.split(delimiter).filter(Boolean).map((dir) => join(dir, setting)),
    ...extra,
    join(home, '.local', 'bin', setting),
    join('/opt/homebrew/bin', setting),
    join('/usr/local/bin', setting),
  ]
  for (const candidate of candidates) if (await isExecutable(candidate)) return candidate
  return setting
}

export const desktopAppClaudeRoot = () => join(homedir(), 'Library', 'Application Support', 'Claude', 'claude-code')

/** claude-code/<version>/…/claude.app/Contents/MacOS/claude, newest version first. */
export async function findInDesktopApp(root: string): Promise<string | undefined> {
  const versions = await readdir(root).catch(() => [] as string[])
  versions.sort(compareVersionsDesc)
  for (const version of versions) {
    const found = await search(join(root, version), 4)
    if (found) return found
  }
  return undefined
}

async function search(dir: string, depth: number): Promise<string | undefined> {
  const direct = [join(dir, 'claude.app', 'Contents', 'MacOS', 'claude'), join(dir, 'claude')]
  for (const candidate of direct) if (await isExecutable(candidate)) return candidate
  if (depth === 0) return undefined
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name === 'claude.app') continue
    const found = await search(join(dir, entry.name), depth - 1)
    if (found) return found
  }
  return undefined
}

async function isExecutable(path: string): Promise<boolean> {
  try {
    await access(path, constants.X_OK)
    return (await stat(path)).isFile()
  } catch {
    return false
  }
}

export function compareVersionsDesc(a: string, b: string): number {
  const parts = (v: string) => v.split(/[.-]/).map((p) => (/^\d+$/.test(p) ? Number(p) : p))
  const [pa, pb] = [parts(a), parts(b)]
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const [x, y] = [pa[i] ?? 0, pb[i] ?? 0]
    if (x === y) continue
    if (typeof x === 'number' && typeof y === 'number') return y - x
    return String(y).localeCompare(String(x))
  }
  return 0
}

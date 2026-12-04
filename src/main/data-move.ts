import { execFileSync } from 'node:child_process'
import { existsSync, lstatSync, readdirSync, readFileSync, readlinkSync, renameSync, symlinkSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { claudeProjectDir } from '@shared/sessions'

/*
 * Scop was renamed Tanomu (SCP-83), and Electron keeps an app's data in a folder named after it, so
 * ~/Library/Application Support/Scop has to become .../Tanomu once, on the first launch of Tanomu.
 *
 * The folder is renamed, never copied: one atomic step on the same disk, no extra space, nothing
 * half-moved. A link is left at the old path, so anything that still names it (a Claude session's
 * transcript, a repo's worktree record, the previous build kept for rollback) keeps working. Then the
 * paths the folder holds to itself are brought up to date: the JSON files' absolute paths, the git
 * worktrees that used to live inside it (`git worktree repair`), and Claude's session folders, which are
 * named after the directory a run worked in, so agents resume where they were.
 *
 * Kept free of Electron so the tests can run it on a temporary folder.
 */

export interface DataMove {
  /** The folder the data was in: ~/Library/Application Support/Scop. */
  from: string
  /** Where it goes: ~/Library/Application Support/Tanomu. */
  to: string
  /** Claude Code's session folders (~/.claude/projects), renamed alongside. */
  claudeProjects?: string[]
  /** Runs `git worktree repair` in a worktree that moved. */
  repair?: (worktree: string) => void
  /** Whether a process is still alive, to tell a running Scop from a stale lock. */
  alive?: (pid: number) => boolean
}

export type DataMoveResult =
  | { kind: 'nothing'; reason: 'no old folder' | 'already moved' | 'new folder exists' }
  /** The old app still has the folder open: moving it under a running Scop would lose its writes. */
  | { kind: 'busy'; pid: number }
  /** The rename itself failed, so nothing changed and the data is still at `from`. */
  | { kind: 'failed'; error: string }
  | { kind: 'moved'; rewritten: string[]; repaired: string[]; sessions: string[]; problems: string[] }

/** The record left in the new folder, so a second launch (and a person) can see what happened. */
export const MOVE_RECORD = 'moved-from-scop.json'

export function moveDataFolder({ from, to, claudeProjects = [], repair = gitWorktreeRepair, alive = processAlive }: DataMove): DataMoveResult {
  const old = lstatOrUndefined(from)
  if (!old) return { kind: 'nothing', reason: 'no old folder' }
  if (old.isSymbolicLink()) return { kind: 'nothing', reason: 'already moved' }
  if (existsSync(to)) return { kind: 'nothing', reason: 'new folder exists' }

  const pid = lockOwner(from)
  if (pid !== undefined && alive(pid)) return { kind: 'busy', pid }

  try {
    renameSync(from, to)
  } catch (error) {
    return { kind: 'failed', error: String((error as Error).message ?? error) }
  }

  const problems: string[] = []
  const attempt = (what: string, step: () => void) => {
    try {
      step()
    } catch (error) {
      problems.push(`${what}: ${(error as Error).message ?? error}`)
    }
  }

  attempt('link at the old path', () => symlinkSync(to, from))
  const rewritten: string[] = []
  attempt('paths in the data files', () => rewritten.push(...rewriteJsonFiles(to, from, to)))
  const repaired: string[] = []
  for (const worktree of movedWorktrees(to)) attempt(`git worktree repair in ${worktree}`, () => (repair(worktree), repaired.push(worktree)))
  const sessions: string[] = []
  for (const root of claudeProjects) attempt(`Claude sessions in ${root}`, () => sessions.push(...linkClaudeSessions(root, from, to)))

  const result: DataMoveResult = { kind: 'moved', rewritten, repaired, sessions, problems }
  attempt('move record', () => writeFileSync(join(to, MOVE_RECORD), `${JSON.stringify({ from, to, at: new Date().toISOString(), ...result }, null, 2)}\n`))
  return result
}

/**
 * Moves a plain folder (the logs) the same way, with a link left behind: the previous build still
 * writes and reads install.log at the old path during the switch.
 */
export function moveFolderWithLink(from: string, to: string): boolean {
  const old = lstatOrUndefined(from)
  if (!old || old.isSymbolicLink() || !old.isDirectory() || existsSync(to)) return false
  try {
    renameSync(from, to)
  } catch {
    return false
  }
  try {
    symlinkSync(to, from)
  } catch {
    // The logs moved; only the old path's link is missing, which nothing depends on for long.
  }
  return true
}

/** Rewrites `from` to `to` in every string of the top-level JSON files that mention it. Returns the files changed. */
export function rewriteJsonFiles(folder: string, from: string, to: string): string[] {
  const changed: string[] = []
  for (const name of readdirSync(folder)) {
    if (!name.endsWith('.json')) continue
    const file = join(folder, name)
    if (!lstatSync(file).isFile()) continue
    const text = readFileSync(file, 'utf8')
    if (!text.includes(from)) continue
    let parsed: unknown
    try {
      parsed = JSON.parse(text)
    } catch {
      continue // Not ours to fix; the link at the old path keeps its paths working.
    }
    const next = replacePaths(parsed, from, to)
    const pretty = /^\{\n|^\[\n/.test(text)
    const temp = `${file}.tmp`
    writeFileSync(temp, pretty ? `${JSON.stringify(next, null, 2)}\n` : JSON.stringify(next), 'utf8')
    renameSync(temp, file)
    changed.push(name)
  }
  return changed
}

/** `from` → `to` in every string of a JSON value, where it is the whole string or a path inside it. Keys too (paths key some maps). */
export function replacePaths(value: unknown, from: string, to: string): unknown {
  if (typeof value === 'string') return replacePath(value, from, to)
  if (Array.isArray(value)) return value.map((item) => replacePaths(item, from, to))
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [replacePath(key, from, to), replacePaths(item, from, to)]))
  }
  return value
}

function replacePath(text: string, from: string, to: string): string {
  if (text === from) return to
  // Only whole path segments: "…/Scop" must not turn "…/Scop Dev/x" into "…/Tanomu Dev/x".
  return text.includes(`${from}/`) ? text.split(`${from}/`).join(`${to}/`) : text
}

/** Linked worktrees inside the data folder (an early Scop kept them in worktrees/<repo>/<branch>). */
export function movedWorktrees(folder: string): string[] {
  const root = join(folder, 'worktrees')
  const found: string[] = []
  for (const repo of readdirOrEmpty(root)) {
    for (const branch of readdirOrEmpty(join(root, repo))) {
      const path = join(root, repo, branch)
      if (lstatOrUndefined(join(path, '.git'))?.isFile()) found.push(path)
    }
  }
  return found
}

/**
 * Claude Code keeps each run's transcript in projects/<the run's folder, with every other character a dash>.
 * A run that worked inside the old folder is resumed from the new one, so its session folder gets a twin
 * under the new name: a link, so the original stays where a previous build would look for it.
 */
export function linkClaudeSessions(projects: string, from: string, to: string): string[] {
  const oldPrefix = claudeProjectDir(from)
  const newPrefix = claudeProjectDir(to)
  // The dashes hide where a folder name ends: "Scop Dev/x" reads like "Scop/Dev/x". Siblings named like the old folder are skipped.
  const siblings = readdirOrEmpty(dirname(from))
    .filter((name) => name !== basename(from) && name.startsWith(basename(from)))
    .map((name) => claudeProjectDir(join(dirname(from), name)))
  const linked: string[] = []
  for (const name of readdirOrEmpty(projects)) {
    if (name !== oldPrefix && !name.startsWith(`${oldPrefix}-`)) continue
    if (siblings.some((sibling) => name === sibling || name.startsWith(`${sibling}-`))) continue
    const twin = newPrefix + name.slice(oldPrefix.length)
    if (lstatOrUndefined(join(projects, twin))) continue
    symlinkSync(name, join(projects, twin))
    linked.push(twin)
  }
  return linked
}

/** The pid holding Chromium's single-instance lock in a data folder (SingletonLock links to "<host>-<pid>"). */
export function lockOwner(folder: string): number | undefined {
  try {
    const target = basename(readlinkSync(join(folder, 'SingletonLock')))
    const pid = Number(target.slice(target.lastIndexOf('-') + 1))
    return Number.isInteger(pid) && pid > 0 ? pid : undefined
  } catch {
    return undefined
  }
}

function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

function gitWorktreeRepair(worktree: string): void {
  execFileSync('git', ['worktree', 'repair'], { cwd: worktree, stdio: 'ignore', timeout: 20_000 })
}

function lstatOrUndefined(path: string) {
  try {
    return lstatSync(path)
  } catch {
    return undefined
  }
}

function readdirOrEmpty(path: string): string[] {
  try {
    return readdirSync(path)
  } catch {
    return []
  }
}

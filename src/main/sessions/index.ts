import type { ExternalSession, RepoSetup } from '@shared/sessions'
import { LIVE_MS, claudeProjectDir, isScopSession, parseClaudeSession, parseCodexSession, within, workedInFolder } from '@shared/sessions'
import { open, readdir, readFile, realpath, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'
import { run } from '../exec'
import type { AreaHandlers } from '../ipc-contract'
import { parseWorktreeList, type WorktreeInfo } from '../git/worktrees'

/**
 * Claude Code and Codex sessions on this Mac, for importing as tasks. Only the files of
 * the folder asked about are opened, and only their ends are read; nothing is copied.
 */

const HEAD_BYTES = 256 * 1024
const TAIL_BYTES = 512 * 1024
const MAX_SESSIONS = 60
/** Sessions from other folders searched for work done here: recent ones only, newest first. */
const MAX_ELSEWHERE = 80
const ELSEWHERE_DAYS = 14
/** The latest lines, where the folder a session is working in now shows up. */
const TAIL_LINES = 400
/** Codex keeps every thread in one dated tree, so only the newest are opened to find a folder's. */
const MAX_CODEX_FILES = 600
const SKILL_DIRS = ['.claude/skills', '.agents/skills', '.codex/skills']
const INSTRUCTION_FILES = ['CLAUDE.md', 'AGENTS.md', 'CLAUDE.local.md', '.claude/CLAUDE.md']

const claudeHome = () => process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude')
const codexHome = () => process.env.CODEX_HOME || join(homedir(), '.codex')

export const sessionsHandlers: AreaHandlers<'sessions'> = {
  async list(folder) {
    const worktrees = await relatedFolders(folder)
    const folders = worktrees.map((w) => w.path)
    // The first is the folder itself; git lists the main checkout first too.
    const linked = worktrees.slice(1).filter((w) => !within(folder, w.path))
    const [claude, codex, base] = await Promise.all([claudeSessions(folders, linked).catch(() => []), codexSessions(folders).catch(() => []), mainBranch(folder)])
    return [...claude, ...codex]
      .filter((session) => !isScopSession(session))
      .map((session) => ({ ...session, base, inWorktree: linked.some((w) => within(session.workedIn ?? session.cwd, w.path)) }))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, MAX_SESSIONS)
  },

  async setup(folder) {
    const instructions = (await Promise.all(INSTRUCTION_FILES.map(async (name) => ((await exists(join(folder, name))) ? name : undefined)))).filter((n): n is string => !!n)
    const skillDirs: string[] = []
    let skills = 0
    for (const dir of SKILL_DIRS) {
      const entries = await readdir(join(folder, dir), { withFileTypes: true }).catch(() => [])
      const found = entries.filter((e) => e.isDirectory() || e.isSymbolicLink() || e.name.endsWith('.md')).length
      if (found) {
        skillDirs.push(dir)
        skills += found
      }
    }
    // .claude is often a symlink to .agents; count those skills once.
    if (skillDirs.includes('.claude/skills') && skillDirs.includes('.agents/skills')) {
      const [a, b] = await Promise.all(['.claude/skills', '.agents/skills'].map((d) => realpathOf(join(folder, d))))
      if (a && a === b) skills = Math.round(skills / 2)
    }
    const setup: RepoSetup = {
      instructions,
      skillDirs,
      skills,
      claudeSettings: await exists(join(folder, '.claude/settings.json')),
      mcp: await exists(join(folder, '.mcp.json')),
    }
    return setup
  },
}

/** The folder and, for a git repository, every worktree of it: sessions often run in a worktree. */
async function relatedFolders(folder: string): Promise<WorktreeInfo[]> {
  const self = { path: folder, branch: 'HEAD' }
  try {
    const worktrees = parseWorktreeList(await run('git', ['worktree', 'list', '--porcelain'], { cwd: folder }))
    return [self, ...worktrees.filter((w) => w.path !== folder)]
  } catch {
    return [self]
  }
}

/** origin's default branch (what `git remote set-head` points at), else main or master. */
async function mainBranch(folder: string): Promise<string | undefined> {
  const remoteHead = await run('git', ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'], { cwd: folder }).catch(() => '')
  if (remoteHead) return remoteHead.replace(/^origin\//, '')
  for (const name of ['main', 'master']) {
    const found = await run('git', ['show-ref', '--verify', '--quiet', `refs/heads/${name}`], { cwd: folder }).then(() => true, () => false)
    if (found) return name
  }
  return undefined
}

async function claudeSessions(folders: string[], linked: WorktreeInfo[]): Promise<ExternalSession[]> {
  const projects = join(claudeHome(), 'projects')
  const dirs = await readdir(projects).catch(() => [] as string[])
  const prefixes = folders.map(claudeProjectDir)
  // Long paths get shortened by Claude Code, so match on the start and check each session's folder below.
  const matching = dirs.filter((dir) => prefixes.some((p) => dir === p || dir.startsWith(p)))
  const files = (
    await Promise.all(
      matching.map(async (dir) => {
        const names = await readdir(join(projects, dir)).catch(() => [] as string[])
        return names.filter((n) => n.endsWith('.jsonl')).map((n) => join(projects, dir, n))
      }),
    )
  ).flat()
  const newest = await newestFirst(files, MAX_SESSIONS * 2)
  const sessions = await Promise.all(
    newest.map(async ({ path, mtime }) => {
      const parsed = parseClaudeSession(await readEnds(path), basename(path, '.jsonl'))
      if (!parsed || !folders.some((f) => within(parsed.cwd, f))) return undefined
      return finish(parsed, mtime)
    }),
  )
  const elsewhere = dirs.filter((dir) => !matching.includes(dir))
  const worked = await workedHere(projects, elsewhere, folders, linked).catch(() => [])
  return [...sessions.filter((s): s is ExternalSession => !!s), ...worked]
}

/**
 * Recent sessions that started in another folder (an app's own workspace, another repo) but
 * kept working in this one, found by the folder's paths in their latest commands and edits.
 */
async function workedHere(projects: string, dirs: string[], folders: string[], linked: WorktreeInfo[]): Promise<ExternalSession[]> {
  const files = (
    await Promise.all(
      dirs.map(async (dir) => {
        const names = await readdir(join(projects, dir)).catch(() => [] as string[])
        return names.filter((n) => n.endsWith('.jsonl')).map((n) => join(projects, dir, n))
      }),
    )
  ).flat()
  const recent = (await newestFirst(files, MAX_ELSEWHERE)).filter(({ mtime }) => Date.now() - mtime.getTime() < ELSEWHERE_DAYS * 86_400_000)
  const found = await Promise.all(
    recent.map(async ({ path, mtime }): Promise<ExternalSession | undefined> => {
      const lines = await readEnds(path)
      const workedIn = workedInFolder(lines.slice(-TAIL_LINES).join('\n'), folders)
      if (!workedIn) return undefined
      const parsed = parseClaudeSession(lines, basename(path, '.jsonl'))
      if (!parsed) return undefined
      const branch = linked.find((w) => w.path === workedIn)?.branch
      return { ...(await finish(parsed, mtime)), workedIn, branch: branch && branch !== 'HEAD' ? branch : parsed.branch, resumable: false }
    }),
  )
  return found.filter((s): s is ExternalSession => !!s)
}

async function codexSessions(folders: string[]): Promise<ExternalSession[]> {
  const files = await codexFiles(join(codexHome(), 'sessions'), MAX_CODEX_FILES)
  if (!files.length) return []
  const names = await codexThreadNames()
  const sessions: ExternalSession[] = []
  for (const path of files) {
    if (sessions.length >= MAX_SESSIONS) break
    const cwd = metaCwd(await firstLine(path))
    if (!cwd || !folders.some((f) => within(cwd, f))) continue
    const id = path.match(/([0-9a-f]{8}-[0-9a-f-]{27,})\.jsonl$/)?.[1]
    const parsed = parseCodexSession(await readEnds(path), id ? names.get(id) : undefined)
    if (!parsed) continue
    const { mtime } = await stat(path)
    sessions.push(await finish(parsed, mtime))
  }
  return sessions
}

/** Codex's sessions/YYYY/MM/DD/rollout-*.jsonl, newest first. */
async function codexFiles(root: string, limit: number): Promise<string[]> {
  const out: string[] = []
  const desc = async (dir: string) => (await readdir(dir).catch(() => [] as string[])).sort().reverse()
  for (const year of await desc(root)) {
    for (const month of await desc(join(root, year))) {
      for (const day of await desc(join(root, year, month))) {
        const names = (await desc(join(root, year, month, day))).filter((n) => n.endsWith('.jsonl'))
        out.push(...names.map((n) => join(root, year, month, day, n)))
        if (out.length >= limit) return out.slice(0, limit)
      }
    }
  }
  return out
}

/** Codex keeps thread names in session_index.jsonl; the last line for a thread wins. */
async function codexThreadNames(): Promise<Map<string, string>> {
  const names = new Map<string, string>()
  const text = await readFile(join(codexHome(), 'session_index.jsonl'), 'utf8').catch(() => '')
  for (const line of text.split('\n')) {
    try {
      const entry = JSON.parse(line) as { id?: string; thread_name?: string }
      if (entry.id && entry.thread_name) names.set(entry.id, entry.thread_name)
    } catch {
      // A partly written line.
    }
  }
  return names
}

async function finish(parsed: NonNullable<ReturnType<typeof parseClaudeSession>>, mtime: Date): Promise<ExternalSession> {
  return {
    ...parsed,
    updatedAt: mtime.toISOString(),
    resumable: await exists(parsed.cwd),
    live: Date.now() - mtime.getTime() < LIVE_MS,
  }
}

async function newestFirst(files: string[], limit: number): Promise<{ path: string; mtime: Date }[]> {
  const stats = await Promise.all(files.map(async (path) => ({ path, mtime: (await stat(path).catch(() => undefined))?.mtime })))
  return stats
    .filter((s): s is { path: string; mtime: Date } => !!s.mtime)
    .sort((a, b) => b.mtime.getTime() - a.mtime.getTime())
    .slice(0, limit)
}

/** Whole lines from the start and the end of a file; the middle of a long session isn't needed. */
async function readEnds(path: string): Promise<string[]> {
  const handle = await open(path, 'r')
  try {
    const { size } = await handle.stat()
    if (size <= HEAD_BYTES + TAIL_BYTES) return (await handle.readFile('utf8')).split('\n')
    const head = Buffer.alloc(HEAD_BYTES)
    const tail = Buffer.alloc(TAIL_BYTES)
    await handle.read(head, 0, HEAD_BYTES, 0)
    await handle.read(tail, 0, TAIL_BYTES, size - TAIL_BYTES)
    const headLines = head.toString('utf8').split('\n').slice(0, -1)
    const tailLines = tail.toString('utf8').split('\n').slice(1)
    return [...headLines, ...tailLines]
  } finally {
    await handle.close()
  }
}

async function firstLine(path: string): Promise<string> {
  const handle = await open(path, 'r')
  try {
    // session_meta carries Codex's base instructions, which can be long.
    const buffer = Buffer.alloc(64 * 1024)
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0)
    return buffer.subarray(0, bytesRead).toString('utf8').split('\n')[0]
  } finally {
    await handle.close()
  }
}

async function exists(path: string): Promise<boolean> {
  return stat(path).then(() => true, () => false)
}

async function realpathOf(path: string): Promise<string | undefined> {
  return realpath(path).catch(() => undefined)
}

/** The folder in a session_meta line, which may be cut short: its base instructions can be long. */
export function metaCwd(line: string): string {
  const match = line.match(/"cwd":("(?:[^"\\]|\\.)*")/)
  try {
    return match ? (JSON.parse(match[1]) as string) : ''
  } catch {
    return ''
  }
}

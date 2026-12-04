import { lstat, readdir, realpath, rm, statfs } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import type { AgentRunState, ID, Project, Task, Workspace } from '@shared/types'
import {
  MIN_BYTES,
  folderLabel,
  generatedVerdict,
  sortItems,
  spaceLevel,
  worktreeVerdict,
  BUILD_FOLDERS,
  type CleanupItem,
  type CleanupProposal,
  type CleanupResult,
  type DiskSpace,
  type SkipReason,
  type SpaceReport,
} from '@shared/cleanup'
import { CommandError, run } from '../exec'
import type { AreaHandlers } from '../ipc-contract'
import { log } from '../shipping/log'
import { anyInside, isInside, mapLimit, parseDuBytes, parseLsofCwds } from './parse'

/** Where task worktrees live (see git/index.ts worktreeAdd). */
const WORKTREES = join(homedir(), '.scop', 'worktrees')
/** The build the installer keeps for a rollback (scripts/install-scop.mjs). */
/** Builds the installer keeps for a rollback: Tanomu's, and the Scop it replaced at the rename. */
const PREVIOUS_APPS = ['/Applications/Tanomu (previous).app', '/Applications/Scop (previous).app']
const DERIVED_DATA = join(homedir(), 'Library', 'Developer', 'Xcode', 'DerivedData')
const NPM_CACHE = join(homedir(), '.npm', '_cacache')

const CHECK_EVERY_MS = 5 * 60_000
const FIRST_CHECK_MS = 20_000
/** A task whose agent is somewhere in a run, as last saved by the window. */
const BUSY: AgentRunState[] = ['running', 'queued', 'waiting']

interface Deps {
  /** The workspace as last saved: tasks, their worktrees and states, projects' folders. */
  workspace: () => Workspace | null
  /** Tasks whose agent main is running or launching right now. */
  running: () => ID[]
  /** Space ran low. */
  emit: (report: SpaceReport) => void
}

/** What main remembers about an offered item, to check it again before removing it. */
interface Offered {
  item: CleanupItem
  /** The repository a worktree belongs to, or the checkout a generated folder sits in. */
  root?: string
  /** A worktree's base branch. */
  base?: string
}

const git = (cwd: string, ...args: string[]) => run('git', args, { cwd, timeoutMs: 30_000 })
const succeeds = (promise: Promise<unknown>) => promise.then(() => true, () => false)

async function isDir(path: string): Promise<boolean> {
  const stats = await lstat(path).catch(() => undefined)
  return !!stats?.isDirectory() && !stats.isSymbolicLink()
}

/** Bytes on disk, without following links (a worktree's `node_modules` is often a link to the main checkout's). */
async function sizeOf(path: string): Promise<number> {
  const output = await run('du', ['-sk', path], { timeoutMs: 120_000 }).catch((error: unknown) => (error instanceof CommandError ? error.stdout : ''))
  return parseDuBytes(output)
}

/** A big folder of many projects (Xcode's DerivedData) measured a child at a time, several at once: about twice as fast. */
async function sizeOfChildren(path: string): Promise<number> {
  const names = await readdir(path).catch(() => [] as string[])
  const sizes = await mapLimit(names, 8, (name) => sizeOf(join(path, name)))
  return sizes.reduce((sum, bytes) => sum + bytes, 0)
}

/** Whether a process works in `path`. lsof reports real paths (/private/var/…), so compare with this folder's real path. */
async function used(cwds: string[] | undefined, path: string): Promise<boolean> {
  if (!cwds) return true
  const real = await realpath(path).catch(() => path)
  return anyInside(cwds, real) || anyInside(cwds, path)
}

/** Every process's working folder: a terminal, a dev server or an agent Scop doesn't know about. Undefined when lsof can't say. */
async function workingFolders(): Promise<string[] | undefined> {
  try {
    return parseLsofCwds(await run('/usr/sbin/lsof', ['-w', '-d', 'cwd', '-Fn'], { timeoutMs: 20_000 }))
  } catch (error) {
    // lsof exits 1 when it couldn't look at some processes, yet lists the rest.
    const listed = error instanceof CommandError ? parseLsofCwds(error.stdout) : []
    return listed.length ? listed : undefined
  }
}

export async function diskSpace(path = homedir()): Promise<DiskSpace> {
  const stats = await statfs(path)
  return { free: stats.bavail * stats.bsize, total: stats.blocks * stats.bsize }
}

async function report(): Promise<SpaceReport> {
  const space = await diskSpace()
  return { space, level: spaceLevel(space) }
}

const taskKey = (task: Task, projects: Project[]) => {
  const key = projects.find((p) => p.id === task.projectId)?.key
  return key ? `${key}-${task.number}` : `#${task.number}`
}
const categoryOf = (task: Task, projects: Project[]) => projects.find((p) => p.id === task.projectId)?.statuses.find((s) => s.id === task.statusId)?.category ?? 'backlog'

/**
 * Disk space and the clean-up: checks free space every few minutes and says when it runs low; scans
 * for what Scop can remove (finished tasks' worktrees, build output, the previous Scop build,
 * caches) and removes what the user ticked, checking each item again first.
 */
export function createDiskService(deps: Deps) {
  let offered = new Map<string, Offered>()
  let timer: NodeJS.Timeout | undefined
  let scanning: Promise<CleanupProposal> | undefined

  /** An agent is at work right now (not merely waiting on the user). */
  const working = () => deps.running().length > 0 || !!deps.workspace()?.tasks.some((t) => t.agent.state === 'running' || t.agent.state === 'queued')

  const busyTasks = () => {
    const ids = new Set(deps.running())
    for (const task of deps.workspace()?.tasks ?? []) if (BUSY.includes(task.agent.state)) ids.add(task.id)
    return ids
  }

  /** The facts about one worktree that decide whether it may go. */
  async function worktreeFacts(path: string, task: Task | undefined, base: string | undefined, busy: Set<ID>, cwds: string[] | undefined) {
    const projects = deps.workspace()?.projects ?? []
    const dirty = await git(path, 'status', '--porcelain').then((out) => out !== '', () => true)
    const knownBase = base && (await succeeds(git(path, 'rev-parse', '--verify', '--quiet', `${base}^{commit}`))) ? base : undefined
    const unmerged = knownBase ? await git(path, 'rev-list', '--count', `${knownBase}..HEAD`).then((n) => n !== '0', () => undefined) : undefined
    return {
      task: task && { key: taskKey(task, projects), title: task.title, category: categoryOf(task, projects) },
      running: !!task && busy.has(task.id),
      // Without lsof nothing can be ruled out: treat every folder as in use.
      inUse: await used(cwds, path),
      dirty,
      unmerged,
      base: knownBase ?? base ?? 'its base',
    }
  }

  /** The repository a worktree belongs to, from its shared git folder. */
  async function repoOf(path: string): Promise<string | undefined> {
    const common = await git(path, 'rev-parse', '--path-format=absolute', '--git-common-dir').catch(() => undefined)
    return common && basename(common) === '.git' ? dirname(common) : undefined
  }

  /** Generated folders at the top of `root` that git ignores and tracks nothing in. */
  async function generatedIn(root: string, where: 'worktree' | 'checkout', owner: string): Promise<Offered[]> {
    const wanted = new Set<string>(where === 'worktree' ? [...BUILD_FOLDERS, 'node_modules'] : BUILD_FOLDERS)
    const names = (await readdir(root).catch(() => [] as string[])).filter((name) => wanted.has(name))
    const found: Offered[] = []
    for (const name of names) {
      const verdict = generatedVerdict(name, where)
      if (!verdict.offer) continue
      const path = join(root, name)
      if (!(await isDir(path)) || !(await isGenerated(root, name))) continue
      const bytes = await sizeOf(path)
      if (bytes < MIN_BYTES) continue
      found.push({
        root,
        item: { id: path, kind: verdict.kind, group: 'build', label: `${name} in ${owner}`, reason: verdict.reason, bytes, safe: verdict.safe },
      })
    }
    return found
  }

  async function isGenerated(root: string, name: string): Promise<boolean> {
    const ignored = await succeeds(git(root, 'check-ignore', '-q', '--', name))
    if (!ignored) return false
    const tracked = await git(root, 'ls-files', '--', name).catch(() => 'unknown')
    return tracked === ''
  }

  async function scan(): Promise<CleanupProposal> {
    const workspace = deps.workspace()
    const tasks = workspace?.tasks ?? []
    const projects = workspace?.projects ?? []
    const busy = busyTasks()
    const cwds = await workingFolders()
    const skipped: Partial<Record<SkipReason, number>> = {}
    const skip = (why: SkipReason) => (skipped[why] = (skipped[why] ?? 0) + 1)
    const next: Offered[] = []

    // Task worktrees: ~/.scop/worktrees/<repo>/<branch>.
    const byPath = new Map(tasks.flatMap((task) => (task.workspace.worktree ? [[resolve(task.workspace.worktree.path), task] as const] : [])))
    async function inWorktrees(): Promise<Offered[]> {
      const folders: string[] = []
      for (const repoDir of await readdir(WORKTREES).catch(() => [])) {
        const parent = join(WORKTREES, repoDir)
        if (!(await isDir(parent))) continue
        for (const name of await readdir(parent).catch(() => [])) if (await isDir(join(parent, name))) folders.push(join(parent, name))
      }
      const found = await mapLimit(folders, 4, async (path): Promise<Offered[]> => {
        const task = byPath.get(resolve(path))
        const repo = await repoOf(path)
        if (!repo) {
          skip('unknown')
          return []
        }
        const base = task?.workspace.worktree?.base ?? (await git(repo, 'rev-parse', '--abbrev-ref', 'HEAD').catch(() => undefined))
        const facts = await worktreeFacts(path, task, base, busy, cwds)
        const verdict = worktreeVerdict(facts)
        const label = facts.task ? `${facts.task.key} · ${facts.task.title}` : folderLabel(basename(path))
        if (verdict.offer) {
          const bytes = await sizeOf(path)
          return [{ root: repo, base, item: { id: path, kind: 'worktree', group: 'worktrees', label, reason: verdict.reason, bytes, safe: verdict.safe, taskId: task?.id } }]
        }
        skip(verdict.why)
        // Work that isn't merged stays, but its build output and packages can go while nothing uses the folder.
        if (verdict.why === 'running' || verdict.why === 'in-use') return []
        return generatedIn(path, 'worktree', facts.task?.key ?? basename(path))
      })
      return found.flat()
    }

    // Projects' own checkouts: packaging output and other build folders, never their node_modules.
    async function inCheckouts(): Promise<Offered[]> {
      const busyCheckouts = new Set(tasks.filter((t) => busy.has(t.id) && !t.workspace.worktree).map((t) => resolve(t.workspace.cwd ?? projects.find((p) => p.id === t.projectId)?.repoPath ?? '/')))
      const checkouts = [...new Map(projects.flatMap((p) => (p.repoPath ? [[resolve(p.repoPath), p] as const] : []))).entries()]
      const found: Offered[] = []
      for (const [root, project] of checkouts) {
        if (busyCheckouts.has(root) || isInside(root, WORKTREES) || !(await isDir(root))) continue
        if (!(await succeeds(git(root, 'rev-parse', '--is-inside-work-tree')))) continue
        found.push(...(await generatedIn(root, 'checkout', project.name)))
      }
      return found
    }

    async function scopAndCaches(): Promise<Offered[]> {
      const found: Offered[] = []
      // The previous build, kept by the installer for a rollback; never the one running.
      for (const previous of PREVIOUS_APPS) {
        if (!(await isDir(previous)) || isInside(process.execPath, previous)) continue
        found.push({
          item: {
            id: previous,
            kind: 'previous-app',
            group: 'scop',
            label: basename(previous),
            reason: previous.includes('/Scop ')
              ? 'Tanomu’s last build from when it was called Scop, kept by the installer in case Tanomu didn’t open'
              : 'The build before this one, kept by the installer in case the new one didn’t open',
            bytes: await sizeOf(previous),
            safe: true,
          },
        })
      }
      // Caches agents fill: offered unticked, and only while no agent is working (one may be building into them).
      if (working()) return found
      const xcodeOpen = await succeeds(run('pgrep', ['-x', 'Xcode']))
      const caches: [string, string, string, boolean][] = [
        [DERIVED_DATA, 'Xcode DerivedData', 'Xcode’s build cache; the next build of each app takes longer', !xcodeOpen],
        [NPM_CACHE, 'npm cache', 'Packages npm downloaded; it fetches them again when needed', true],
      ]
      for (const [path, label, reason, allowed] of caches) {
        if (!allowed || !(await isDir(path))) continue
        const bytes = await sizeOfChildren(path)
        if (bytes >= MIN_BYTES) found.push({ item: { id: path, kind: 'cache', group: 'caches', label, reason, bytes, safe: false } })
      }
      return found
    }

    // Measuring is the slow part (Xcode's cache alone can take seconds): all three at once.
    next.push(...(await Promise.all([inWorktrees(), inCheckouts(), scopAndCaches()])).flat())

    offered = new Map(next.map((entry) => [entry.item.id, entry]))
    return { space: await diskSpace(), items: sortItems(next.map((entry) => entry.item)), skipped }
  }

  /** Checks an offered item again, right before removing it: the reason it may not go, if any. */
  async function stillSafe(entry: Offered, busy: Set<ID>, cwds: string[] | undefined): Promise<string | undefined> {
    const { item, root } = entry
    if (!(await isDir(item.id))) return 'It’s no longer there.'
    switch (item.kind) {
      case 'worktree': {
        const task = deps.workspace()?.tasks.find((t) => t.id === item.taskId)
        const verdict = worktreeVerdict(await worktreeFacts(item.id, task, entry.base, busy, cwds))
        if (verdict.offer) return undefined
        return { running: 'An agent started working in it.', 'in-use': 'Something is using the folder.', uncommitted: 'It has uncommitted changes now.', unmerged: 'It has commits that aren’t merged.', unknown: 'Tanomu couldn’t check it.' }[verdict.why]
      }
      case 'build-output':
      case 'dependencies': {
        if (!root || !(await isGenerated(root, basename(item.id)))) return 'Git no longer ignores it.'
        const task = deps.workspace()?.tasks.find((t) => t.workspace.worktree && resolve(t.workspace.worktree.path) === resolve(root))
        if (task && busy.has(task.id)) return 'An agent started working in it.'
        if (isInside(root, WORKTREES) && (await used(cwds, root))) return 'Something is using the folder.'
        return undefined
      }
      case 'previous-app':
        return PREVIOUS_APPS.includes(item.id) && !isInside(process.execPath, item.id) ? undefined : 'It’s the build that’s running.'
      case 'cache':
        return working() ? 'An agent is working, and may be using it.' : undefined
    }
  }

  async function clean(ids: string[]): Promise<CleanupResult> {
    const busy = busyTasks()
    const cwds = await workingFolders()
    const result: CleanupResult = { freed: 0, space: { free: 0, total: 0 }, removed: [], failed: [], worktrees: [] }
    const repos = new Set<string>()
    for (const id of new Set(ids)) {
      const entry = offered.get(id)
      if (!entry) {
        result.failed.push({ id, label: basename(id), message: 'It wasn’t in the list any more. Look again.' })
        continue
      }
      const { item } = entry
      try {
        const unsafe = await stillSafe(entry, busy, cwds)
        if (unsafe) throw new Error(unsafe)
        // git refuses a worktree with uncommitted or untracked files: a last guard on top of the checks above.
        if (item.kind === 'worktree' && entry.root) {
          await git(entry.root, 'worktree', 'remove', '--', item.id)
          repos.add(entry.root)
          if (item.taskId) result.worktrees.push({ taskId: item.taskId, path: item.id })
        } else {
          await rm(item.id, { recursive: true, force: true })
        }
        result.removed.push(id)
        result.freed += item.bytes
        offered.delete(id)
        log.info('[disk] removed', item.kind, item.id, item.bytes)
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        log.warn('[disk] kept', item.id, message)
        result.failed.push({ id, label: item.label, message })
      }
    }
    for (const repo of repos) await git(repo, 'worktree', 'prune').catch(() => undefined)
    result.space = await diskSpace()
    return result
  }

  async function check(): Promise<void> {
    try {
      const current = await report()
      if (current.level !== 'ok') deps.emit(current)
    } catch (error) {
      log.warn('[disk] couldn’t read free space', error instanceof Error ? error.message : String(error))
    }
  }

  const handlers: AreaHandlers<'disk'> = {
    space: report,
    scan() {
      // Two windows asking at once share one scan.
      scanning ??= scan().finally(() => (scanning = undefined))
      return scanning
    },
    clean,
  }

  return {
    handlers,
    start() {
      timer = setTimeout(function tick() {
        void check()
        timer = setTimeout(tick, CHECK_EVERY_MS)
      }, FIRST_CHECK_MS)
    },
    /** An agent failed on a full disk: say so now rather than at the next check. */
    checkNow: check,
    shutdown() {
      clearTimeout(timer)
    },
  }
}

import { app, shell } from 'electron'
import { spawn, type ChildProcess } from 'node:child_process'
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readSync, statSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { canCancelInstall, canHurryInstall, type BuildSource, type InstallState, type InstallStatus } from '@shared/release'
import { resolveBinary } from '../agent/claude-path'
import { agentEnv } from '../agent/shell-env'
import { run } from '../exec'
import { advance, failureFor, findInstallHelper, installEnv, parseCommits, parseSourceRecord, readInstallLine } from './install-parse'
import { log } from './log'

const SCRIPT = join('scripts', 'install-tanomu.mjs')
/**
 * The install script's own log, where its helper writes; Tanomu sends its run of the script there too, so it's one log.
 * Fixed rather than the app's logs folder: a development build follows the installed app's installs too.
 */
const LOG = join(homedir(), 'Library', 'Logs', 'Tanomu', 'install.log')
const FOLLOW_EVERY = 500
/** How often an idle Scop looks at install.log for an install a task's agent started. */
const WATCH_EVERY = 3_000
/** How much of install.log to read back when Scop picks up an install it didn't start. */
const TAIL_BYTES = 4_096

/*
 * Settings › About › Install: runs scripts/install-tanomu.mjs from the checkout this copy of Tanomu was
 * built from, and shows its progress. The script's output goes straight to install.log (no pipe back
 * to Scop, which the script outlives) and Scop follows that file. Inside the installed app the script
 * builds, then hands the swap to a helper and exits; the helper's lines land in the same log, so
 * following the file covers the whole install: checks, build, waiting for agents, the restart notice,
 * then quitting Scop, which ends this process too.
 */
export function createInstallService(emit: (status: InstallStatus) => void) {
  let state: InstallState = { kind: 'idle' }
  let known: Pick<InstallStatus, 'source' | 'problem'> = {}
  let script: ChildProcess | undefined
  let helper: number | undefined
  let follower: NodeJS.Timeout | undefined
  let offset = 0
  let partial = ''
  let failure: string | undefined
  let problem: string | undefined
  let installed = false
  let cancelled = false
  /** Between pressing Install and the script starting (reading the checkout takes a moment), so a second press waits its turn. */
  let starting = false

  const status = (): InstallStatus => ({ ...known, state })
  const set = (next: InstallState) => {
    state = next
    emit(status())
  }
  const alive = (child: ChildProcess | undefined): child is ChildProcess => !!child && child.exitCode === null && child.signalCode === null

  /** Reads what the installer wrote since last time and moves the state along. */
  function drain(): void {
    let fd: number | undefined
    try {
      const size = statSync(LOG).size
      if (size <= offset) return
      fd = openSync(LOG, 'r')
      const chunk = Buffer.alloc(size - offset)
      readSync(fd, chunk, 0, chunk.length, offset)
      offset = size
      const lines = (partial + chunk.toString('utf8')).split('\n')
      partial = lines.pop() ?? ''
      for (const raw of lines) take(raw)
    } catch {
      // The log is the installer's; a missed read is caught up on the next tick.
    } finally {
      if (fd !== undefined) closeSync(fd)
    }
  }

  function take(raw: string): void {
    const line = readInstallLine(raw)
    if (line.helper) helper = line.helper
    if (line.failure) failure = line.failure
    if (line.problem) problem ??= line.output
    if (line.installed) installed = true
    if (state.kind === 'running') {
      const next = advance(state, line)
      if (next !== state) set(next)
    }
  }

  function follow(): void {
    drain()
    if (state.kind !== 'running' || alive(script)) return
    // The script has exited. Inside the app a helper carries on; once it's gone without quitting Scop, it failed.
    if (helper && running(helper)) return
    finish()
  }

  function finish(): void {
    drain()
    stopFollowing()
    if (cancelled || state.kind !== 'running') return
    const at = new Date().toISOString()
    if (installed) set({ kind: 'installed', at })
    else set({ kind: 'failed', message: failure ?? failureFor(state.step), detail: problem, at })
    void refresh()
  }

  function stopFollowing(): void {
    clearInterval(follower)
    follower = undefined
  }

  async function refresh(): Promise<InstallStatus> {
    known = await readSource()
    emit(status())
    return status()
  }

  /** Signals the installer only when the pid is still the installer's, never a process that reused it. */
  async function signal(pid: number, name: NodeJS.Signals): Promise<void> {
    const command = await run('ps', ['-o', 'command=', '-p', String(pid)]).catch(() => '')
    if (command.includes(SCRIPT)) kill(pid, name)
  }

  /** install.log's size when an idle Scop last looked: a helper writing to it is the sign to look for one. */
  let watchedSize = logSize()
  let looking = false

  /**
   * A task's agent ran the install script (AGENTS.md, "Installing from a Scop task"): Scop didn't
   * start it, but its helper waits here for agents. Picking it up shows the install like one of
   * Scop's own, so Restart now and Cancel work on it instead of a `kill -USR2` in Terminal.
   */
  async function adoptHelper(): Promise<void> {
    const busy = () => state.kind === 'running' || starting
    if (looking || busy() || !app.isPackaged) return
    looking = true
    try {
      const pid = findInstallHelper(await run('ps', ['-axo', 'pid=,command=']).catch(() => ''), resolve(app.getPath('exe'), '..', '..', '..'))
      if (!pid || busy()) return
      log.info('[install] picked up the helper a task started', pid)
      helper = pid
      script = undefined
      installed = cancelled = false
      set({ kind: 'running', step: 'wait', startedAt: new Date().toISOString() })
      // Read back the last lines for how many agents it waits for, then forget what older runs said.
      const size = logSize()
      offset = Math.max(0, size - TAIL_BYTES)
      partial = ''
      drain()
      failure = problem = undefined
      installed = false
      known = await readSource()
      emit(status())
      stopFollowing()
      follower = setInterval(follow, FOLLOW_EVERY)
    } finally {
      looking = false
    }
  }

  const watcher = setInterval(() => {
    if (state.kind === 'running' || starting) return
    const size = logSize()
    if (size === watchedSize) return
    watchedSize = size
    void adoptHelper()
  }, WATCH_EVERY)
  void adoptHelper()

  return {
    handlers: {
      installStatus: refresh,

      async installBuild(options?: { now?: boolean }): Promise<InstallStatus> {
        if (state.kind === 'running' || starting) throw new Error('Tanomu is already being installed.')
        starting = true
        let node: string, env: NodeJS.ProcessEnv
        try {
          known = await readSource()
          ;[node, env] = await Promise.all([resolveBinary('node'), agentEnv()])
        } finally {
          starting = false
        }
        const source = known.source
        if (!source) throw new Error(known.problem ?? 'This copy of Tanomu wasn’t built from a checkout on this Mac.')

        const args = [join(source.checkout, SCRIPT), '--by-app']
        // Replace this very copy and wait on its own agents, wherever it's installed and whatever data folder it uses.
        // A development build installs the usual /Applications/Tanomu.app instead.
        if (app.isPackaged) args.push('--app', resolve(app.getPath('exe'), '..', '..', '..'), '--data', app.getPath('userData'))
        if (options?.now) args.push('--now')

        mkdirSync(dirname(LOG), { recursive: true })
        appendFileSync(LOG, `\n— ${new Date().toISOString()} Installing ${source.branch} at ${source.head.slice(0, 7)} from ${source.checkout}, started in Tanomu —\n`)
        offset = statSync(LOG).size
        partial = ''
        helper = failure = problem = undefined
        installed = cancelled = false

        const out = openSync(LOG, 'a')
        try {
          // A process group of its own, so Cancel stops the whole build (npm, tsc, electron-builder) at once.
          script = spawn(node, args, { cwd: source.checkout, env: installEnv(env), detached: true, stdio: ['ignore', out, out] })
        } finally {
          closeSync(out)
        }
        script.on('error', (error) => {
          failure = (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'Node.js wasn’t found on your login shell’s PATH.' : error.message
          finish()
        })
        script.on('exit', () => follow())
        log.info('[install] started', args.join(' '))
        set({ kind: 'running', step: 'checks', startedAt: new Date().toISOString() })
        stopFollowing()
        follower = setInterval(follow, FOLLOW_EVERY)
        return status()
      },

      async cancelInstall(): Promise<InstallStatus> {
        if (!canCancelInstall(state)) return status()
        cancelled = true
        stopFollowing()
        if (alive(script) && script.pid) kill(-script.pid, 'SIGTERM')
        if (helper) await signal(helper, 'SIGTERM')
        appendFileSync(LOG, `— ${new Date().toISOString()} Cancelled in Tanomu —\n`)
        log.info('[install] cancelled')
        set({ kind: 'idle' })
        return status()
      },

      async hurryInstall(): Promise<InstallStatus> {
        if (!canHurryInstall(state)) return status()
        // Inside the app the helper is waiting; in a development build, the script itself.
        const waiting = helper ?? (alive(script) ? script.pid : undefined)
        if (waiting) await signal(waiting, 'SIGUSR2')
        return status()
      },

      async showInstallLog(): Promise<void> {
        if (existsSync(LOG)) await shell.openPath(LOG)
        else shell.showItemInFolder(dirname(LOG))
      },
    },

    /**
     * Quitting mid-build stops the build: it would otherwise install behind the user's back. A helper already waiting
     * for agents is left to it: with Scop gone it swaps at once and reopens Scop, which resumes the agents the quit stopped.
     */
    shutdown(): void {
      clearInterval(watcher)
      stopFollowing()
      if (alive(script) && script.pid && state.kind === 'running' && ['checks', 'build', 'sign'].includes(state.step)) {
        cancelled = true
        kill(-script.pid, 'SIGTERM')
      }
    },
  }
}

function logSize(): number {
  try {
    return statSync(LOG).size
  } catch {
    return 0
  }
}

/** A negative pid signals the whole process group. A process that has just exited is no error. */
function kill(pid: number, signal: NodeJS.Signals): void {
  try {
    process.kill(pid, signal)
  } catch {
    // Already gone.
  }
}

function running(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

/** The checkout this copy was built from (the record the install script leaves in the app), or a development build's own. */
async function readSource(): Promise<Pick<InstallStatus, 'source' | 'problem'>> {
  let checkout: string
  let built: BuildSource['built']
  if (app.isPackaged) {
    const record = parseSourceRecord(await readFile(join(process.resourcesPath, 'build-source.json'), 'utf8').catch(() => ''))
    if (!record) return {}
    ;({ checkout, built } = record)
  } else {
    checkout = app.getAppPath()
  }
  if (!existsSync(join(checkout, SCRIPT))) return { problem: `${checkout} is gone, or has no install script any more.` }

  const git = (...args: string[]) => run('git', args, { cwd: checkout, timeoutMs: 10_000 })
  try {
    const [branch, head, changes] = await Promise.all([git('rev-parse', '--abbrev-ref', 'HEAD'), git('rev-parse', 'HEAD'), git('status', '--porcelain', '--untracked-files=no')])
    let ahead: BuildSource['ahead'] = []
    let aheadCount: number | undefined
    if (built) {
      try {
        const range = `${built.commit}..HEAD`
        const [count, recent] = await Promise.all([git('rev-list', '--count', range), git('log', '--format=%h%x09%s', '-n', '3', range)])
        aheadCount = Number(count)
        ahead = parseCommits(recent)
      } catch {
        // The build's commit isn't in the checkout (rewritten history): nothing to count against.
      }
    }
    return { source: { checkout, built, branch, head, ahead, aheadCount, dirty: changes !== '' } }
  } catch (error) {
    return { problem: `Couldn’t read the checkout at ${checkout}: ${(error as Error).message}` }
  }
}

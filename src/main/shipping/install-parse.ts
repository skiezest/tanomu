import type { BuildSource, InstallState, InstallStep } from '@shared/release'

/*
 * Reading scripts/install-scop.mjs from the outside: its "›" step lines, its "✗" failures, the
 * build-source.json it leaves in each build, and the environment it runs in. Plain functions, so
 * they're tested without Electron (install-parse.test.ts).
 */

/** What one line of the installer's output says. */
export interface InstallLine {
  step?: InstallStep
  /** Agents the installer is waiting for. */
  agents?: number
  /** The helper that finishes the install after the script Scop started has exited. */
  helper?: number
  /** Seconds until Scop quits. */
  notice?: number
  /** The installer gave up, and why. */
  failure?: string
  /** The new build is in place. */
  installed?: boolean
  /** Output of the tools it runs (tsc, the tests, the build), for the line under the step. */
  output?: string
  /** The output is an error of theirs: a type error, a failed test, a failed build step. */
  problem?: boolean
}

const STEP_LINES: [RegExp, InstallStep][] = [
  [/^Typecheck and tests$/, 'checks'],
  [/^Building$/, 'build'],
  [/^Signing (ad hoc|with )/, 'sign'],
  // Scop is the old name, which the script uses while it replaces a Scop from before the rename.
  [/^Quitting the running (Tanomu|Scop)\b/, 'quit'],
  [/^Installing to /, 'swap'],
  [/^Opening the new build$/, 'open'],
]

const COLOUR_CODES = /\x1b\[[0-9;?]*[A-Za-z]/g
const MAX_OUTPUT = 160
/** tsc's errors, node:test's failures, electron-builder's ⨯ and npm's own. */
const PROBLEM = /\berror TS\d+:|^✖ |^⨯ |^not ok |^npm error (?!code|path|command|workspace|location|A complete log)/

export function readInstallLine(raw: string): InstallLine {
  const line = raw.replace(COLOUR_CODES, '').replace(/\r/g, '').trim()
  if (!line) return {}
  if (line.startsWith('✗ ')) return { failure: line.slice(2).trim() }
  if (!line.startsWith('› ')) {
    const output = line.length > MAX_OUTPUT ? `${line.slice(0, MAX_OUTPUT - 1)}…` : line
    return PROBLEM.test(line) ? { output, problem: true } : { output }
  }

  const said = line.slice(2)
  for (const [pattern, step] of STEP_LINES) if (pattern.test(said)) return { step }
  if (said === 'Installed.') return { installed: true }
  const helper = said.match(/\bhelper \(pid (\d+)\)/)
  if (helper) return { step: 'wait', helper: Number(helper[1]) }
  const waiting = said.match(/^(\d+) (?:other )?agents? (?:is|are) mid-run/)
  if (waiting) return { step: 'wait', agents: Number(waiting[1]) }
  if (said.startsWith('Not waiting for agents')) return { step: 'wait', agents: 0 }
  const notice = said.match(/^Restarting (?:Tanomu|Scop) in (\d+)s$/)
  if (notice) return { step: 'notice', notice: Number(notice[1]) }
  return {}
}

type Running = Extract<InstallState, { kind: 'running' }>

/** The running install after one more line. A new step clears what the last one showed. */
export function advance(state: Running, line: InstallLine, now = new Date()): Running {
  let next = state
  if (line.step && line.step !== next.step) next = { kind: 'running', step: line.step, startedAt: next.startedAt }
  if (line.agents !== undefined) next = { ...next, agents: line.agents }
  if (line.notice !== undefined) next = { ...next, restartAt: new Date(now.getTime() + line.notice * 1000).toISOString() }
  if (line.output) next = { ...next, line: line.output }
  return next
}

/** Why the script stopped, when it died without a "✗" line of its own (a failed command throws instead). */
export function failureFor(step: InstallStep): string {
  switch (step) {
    case 'checks':
      return 'The typecheck or the tests failed, so nothing was installed.'
    case 'build':
      return 'The build failed, so nothing was installed.'
    case 'sign':
      return 'Signing the build failed, so nothing was installed.'
    case 'wait':
    case 'notice':
      return 'The installer stopped before restarting Tanomu. Nothing was replaced.'
    case 'quit':
    case 'swap':
    case 'open':
      return 'The installer stopped partway. If Tanomu doesn’t reopen, “Tanomu (previous).app” next to it is the build that was running.'
  }
}

/** Contents/Resources/build-source.json, as the install script writes it; undefined when it's missing or malformed. */
export function parseSourceRecord(json: string): { checkout: string; built: NonNullable<BuildSource['built']> } | undefined {
  try {
    const record = JSON.parse(json) as Record<string, unknown>
    const { checkout, commit, branch, dirty, builtAt } = record
    if (typeof checkout !== 'string' || typeof commit !== 'string' || !/^[0-9a-f]{7,64}$/.test(commit)) return undefined
    return {
      checkout,
      built: { commit, branch: typeof branch === 'string' ? branch : 'HEAD', dirty: dirty === true, at: typeof builtAt === 'string' ? builtAt : '' },
    }
  } catch {
    return undefined
  }
}

/** `git log --format=%h%x09%s` → commits, newest first. */
export function parseCommits(log: string): BuildSource['ahead'] {
  return log
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const tab = line.indexOf('\t')
      return tab < 0 ? { sha: line, subject: '' } : { sha: line.slice(0, tab), subject: line.slice(tab + 1) }
    })
}

/**
 * The environment the installer runs in: the login shell's (for node and npm), without what a development
 * Scop's own tooling set. NODE_ENV=development would make `vite build` produce a development build.
 */
export function installEnv(base: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {}
  for (const [key, value] of Object.entries(base)) {
    if (key === 'NODE_ENV' || key === 'NODE_OPTIONS' || key.startsWith('ELECTRON_') || key.startsWith('npm_') || key.startsWith('VITE_')) continue
    env[key] = value
  }
  return env
}

/**
 * The install helper waiting to replace this copy of Tanomu, from `ps -axo pid=,command=`: a task's
 * agent ran the install script, which handed the swap to `install-tanomu.mjs … --swap` for `app`
 * (`install-scop.mjs`, its name before the rename, when that's what was run).
 * Tanomu didn't start it, so this is how it finds the helper to offer Restart now (SIGUSR2) and Cancel.
 */
export function findInstallHelper(ps: string, app: string): number | undefined {
  for (const raw of ps.split('\n')) {
    const match = raw.trim().match(/^(\d+)\s+(.*)$/)
    if (!match) continue
    const command = ` ${match[2]} `
    if (/scripts\/install-(tanomu|scop)\.mjs /.test(command) && command.includes(' --swap ') && command.includes(` --app ${app} `)) return Number(match[1])
  }
  return undefined
}

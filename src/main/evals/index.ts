import { spawn, type ChildProcess } from 'node:child_process'
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { createInterface } from 'node:readline'
import { activeAccount } from '@shared/accounts'
import { runEffort } from '@shared/effort'
import { explainFailure, onAccount, type Fix } from '@shared/fixes'
import { isLocalModel } from '@shared/local-models'
import { MAX_ANSWER_CHARS, MAX_WRITTEN_CHARS, type EvalEvent, type EvalResult, type EvalRunRequest, type EvalTest, type ResultKey, type SetupIndex } from '@shared/evals'
import type { AreaHandlers } from '../ipc-contract'
import type { WorkspaceStore } from '../workspace'
import { accountEnv } from '../agent/accounts'
import { effortEnv, notFoundMessage } from '../agent/claude-cli'
import { resolveClaude } from '../agent/claude-path'
import { claudeEnv } from '../agent/claude-runtime'
import { agentEnv } from '../agent/shell-env'
import { agentArgs, judgeArgs } from './args'
import { judgeFailure, judgePrompt, parseVerdict } from './judge'
import { layoutSetup, notesContext } from './layout'
import { runPool } from './pool'
import { EvalTranscript } from './transcript'

/** Answers in flight at once, across both setups. Each is a Claude Code process, then its judge. */
const CONCURRENCY = 4
const AGENT_TIMEOUT_MS = 10 * 60_000
const JUDGE_TIMEOUT_MS = 3 * 60_000
const STOP_GRACE_MS = 3000
const STDERR_TAIL_CHARS = 4000

/** Failures no other answer of the run would get past: Claude Code missing, signed out, or out of usage. */
const FATAL: ReadonlySet<Fix['kind']> = new Set(['claude-install', 'claude-sign-in', 'switch-account'])

interface Run {
  stopped: boolean
  children: Set<ChildProcess>
  /** What stopped the whole run, once something has. */
  fatal?: { error: string; fix?: Fix }
}

interface Context {
  request: EvalRunRequest
  run: Run
  claude: string
  env: NodeJS.ProcessEnv
  account: { id: string; name: string }
  judgeDir: string
  send(key: ResultKey, patch: Partial<EvalResult>): void
}

/**
 * Runs evals (shared/evals.ts): each test on each setup, in a throwaway folder that holds only that setup's files,
 * then a judge grades the answer against the test's criteria. Runs go on the active Claude account, side by side up
 * to CONCURRENCY at a time, and every answer's progress is sent as an event. The folders are removed as each answer
 * finishes. Nothing here touches the project's own files.
 */
export function createEvalService(workspace: WorkspaceStore, emit: (event: EvalEvent) => void) {
  const runs = new Map<string, Run>()

  async function execute(request: EvalRunRequest, run: Run): Promise<void> {
    const { runId, evalId } = request
    const done = (state: 'done' | 'stopped' | 'error', failure?: { error: string; fix?: Fix }) => emit({ type: 'done', runId, evalId, state, ...failure })
    if (isLocalModel(request.model)) return done('error', { error: 'Evals run on Claude’s own models for now. Pick one in the eval’s model menu.' })

    const settings = workspace.settings()
    const account = activeAccount(settings)
    const claude = await resolveClaude(settings.claudePath)
    const env = await accountEnv(account.id, claudeEnv(claude, await agentEnv()))
    const judgeDir = await mkdtemp(join(tmpdir(), 'tanomu-judge-'))
    const context: Context = { request, run, claude, env, account, judgeDir, send: (key, patch) => emit({ type: 'result', runId, evalId, key, patch }) }

    const jobs = request.tests.flatMap((test) => Array.from({ length: request.repeats }, (_, attempt) => ([0, 1] as const).map((setup) => ({ test, setup, attempt }))).flat())
    try {
      await runPool(jobs, CONCURRENCY, async ({ test, setup, attempt }) => {
        if (run.stopped || run.fatal) return
        await answerAndGrade(context, test, setup, attempt).catch((error: Error) => context.send({ testId: test.id, setup, attempt }, { state: 'error', error: error.message }))
      })
    } finally {
      await rm(judgeDir, { recursive: true, force: true })
    }
    done(run.stopped ? 'stopped' : run.fatal ? 'error' : 'done', run.fatal)
  }

  const handlers: AreaHandlers<'evals'> = {
    async run(request) {
      const run: Run = { stopped: false, children: new Set() }
      runs.set(request.runId, run)
      void execute(request, run)
        .catch((error: Error) => emit({ type: 'done', runId: request.runId, evalId: request.evalId, state: 'error', error: error.message }))
        .finally(() => runs.delete(request.runId))
    },
    async stop(runId) {
      const run = runs.get(runId)
      if (!run) return
      run.stopped = true
      for (const child of run.children) stopChild(child)
    },
    async running() {
      return [...runs.keys()]
    },
  }

  return {
    handlers,
    get busy() {
      return runs.size > 0
    },
    async shutdown() {
      await Promise.all([...runs.keys()].map((id) => handlers.stop(id)))
    },
  }
}

/** One answer: lay out the setup's folder, run the agent in it, then have the judge grade what it said and wrote. */
async function answerAndGrade(context: Context, test: EvalTest, setup: SetupIndex, attempt: number): Promise<void> {
  const { request, run, send } = context
  const key: ResultKey = { testId: test.id, setup, attempt }
  const folder = await mkdtemp(join(tmpdir(), 'tanomu-eval-'))
  try {
    const real = await realpath(folder)
    const placed = layoutSetup(request.setups[setup])
    await Promise.all(placed.map(async (file) => {
      const target = join(real, file.path)
      await mkdir(dirname(target), { recursive: true })
      await writeFile(target, file.content, 'utf8')
    }))

    send(key, { state: 'running' })
    const transcript = new EvalTranscript([real, folder], skillFiles(placed.map((file) => file.path)))
    const effort = request.effort
    const started = Date.now()
    const exit = await runClaude(context, agentArgs({ model: request.model, effort, notes: notesContext(placed, real) }), {
      cwd: real,
      env: effortEnv(context.env, effort),
      input: test.prompt,
      timeoutMs: AGENT_TIMEOUT_MS,
      onLine: (line) => {
        if (transcript.push(line)) send(key, { read: [...transcript.read] })
      },
    })
    if (run.stopped) return
    const outcome = transcript.outcome
    if (!outcome || !outcome.ok) {
      const failure = failureOf(outcome?.text, exit, context, AGENT_TIMEOUT_MS)
      if (failure.fix && FATAL.has(failure.fix.kind)) run.fatal ??= failure
      return send(key, { state: 'error', read: [...transcript.read], ...failure })
    }

    const wrote = await Promise.all(transcript.wrote.map(async (path) => ({ path, content: clip(await readFile(join(real, path), 'utf8').catch(() => ''), MAX_WRITTEN_CHARS) })))
    const answer = clip(outcome.text, MAX_ANSWER_CHARS)
    send(key, {
      state: 'judging',
      answer,
      read: [...transcript.read],
      wrote,
      tokens: outcome.tokens,
      costUsd: outcome.costUsd,
      durationMs: outcome.durationMs ?? Date.now() - started,
      turns: outcome.turns,
    })

    const judged = await runClaude(context, judgeArgs({ model: request.judgeModel, effort: runEffort(request.judgeModel, 'medium') }), {
      cwd: context.judgeDir,
      env: effortEnv(context.env, runEffort(request.judgeModel, 'medium')),
      input: judgePrompt(test, answer, wrote),
      timeoutMs: JUDGE_TIMEOUT_MS,
    })
    if (run.stopped) return
    const verdict = parseVerdict(judged.stdout, test.criteria.length)
    if (verdict) return send(key, { state: 'done', verdict })
    const failure = failureOf(judgeFailure(judged.stdout), judged, context, JUDGE_TIMEOUT_MS)
    if (failure.fix && FATAL.has(failure.fix.kind)) run.fatal ??= failure
    send(key, { state: 'error', error: `Couldn’t grade this answer: ${failure.error}`, ...(failure.fix && { fix: failure.fix }) })
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
}

/** Skill name → its SKILL.md in the folder, so invoking a skill counts as reading it. */
function skillFiles(paths: readonly string[]): Map<string, string> {
  const skills = new Map<string, string>()
  for (const path of paths) {
    const name = /^\.claude\/skills\/([^/]+)\/SKILL\.md$/.exec(path)?.[1]
    if (name) skills.set(name, path)
  }
  return skills
}

interface Exit {
  code: number | null
  stdout: string
  stderr: string
  spawnError?: NodeJS.ErrnoException
  timedOut: boolean
}

/** Why a run gave no answer, in words the result card can show, with the one-click fix when there is one. */
function failureOf(reported: string | undefined, exit: Exit, context: Context, timeoutMs: number): { error: string; fix?: Fix } {
  if (exit.spawnError?.code === 'ENOENT') return { error: notFoundMessage(context.claude), fix: { kind: 'claude-install' } }
  if (exit.timedOut) return { error: `It took longer than ${Math.round(timeoutMs / 60_000)} minutes, so Tanomu stopped it.` }
  const text = reported || exit.spawnError?.message || exit.stderr.trim() || `Claude Code exited with code ${exit.code}.`
  const explained = onAccount(explainFailure(text), context.account)
  return { error: explained.text, ...(explained.fix && { fix: explained.fix }) }
}

/** Runs Claude Code with the prompt on stdin; lines go to `onLine` as they come, and stdout is kept when there is none. */
function runClaude(
  context: Context,
  args: string[],
  options: { cwd: string; env: NodeJS.ProcessEnv; input: string; timeoutMs: number; onLine?: (line: string) => void },
): Promise<Exit> {
  return new Promise((resolve) => {
    const child = spawn(context.claude, args, { cwd: options.cwd, env: options.env, stdio: ['pipe', 'pipe', 'pipe'] })
    context.run.children.add(child)
    let stdout = ''
    let stderr = ''
    let spawnError: NodeJS.ErrnoException | undefined
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      stopChild(child)
    }, options.timeoutMs)

    child.stdin?.on('error', () => undefined)
    child.stdin?.end(options.input)
    createInterface({ input: child.stdout! }).on('line', (line) => {
      if (options.onLine) options.onLine(line)
      else stdout += `${line}\n`
    })
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr = (stderr + chunk.toString('utf8')).slice(-STDERR_TAIL_CHARS)
    })
    child.on('error', (error) => {
      spawnError = error
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      context.run.children.delete(child)
      resolve({ code, stdout, stderr, spawnError, timedOut })
    })
  })
}

/** Asks Claude Code to stop (it saves nothing here, but exits cleanly on SIGINT), then makes sure. */
function stopChild(child: ChildProcess): void {
  if (child.exitCode !== null || child.signalCode !== null) return
  child.kill('SIGINT')
  const force = setTimeout(() => child.kill('SIGKILL'), STOP_GRACE_MS)
  child.once('close', () => clearTimeout(force))
}

function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}\n\n(Clipped at ${max.toLocaleString('en')} characters.)` : text
}


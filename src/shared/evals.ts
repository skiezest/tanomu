import type { Effort } from './effort'
import type { Fix } from './fixes'
import { normalizeModel } from './models'
import type { ID, ISODate } from './types'

/**
 * Evals: how two setups do on the same tests (Alex, 2026-12-06: "compare how two setups do compared to each other").
 * A setup is the context an agent gets: some of a project's mind maps and skills, as they are now or frozen as they
 * were. Tanomu runs Claude Code once per test and setup, in a throwaway folder that holds only that setup's files,
 * then a judge checks each answer against the test's criteria. Plain JSON: it lives in the workspace with its project.
 * See knowledge/explore/evals.md.
 */

/** One job for the agent, and what a good answer must do. */
export interface EvalTest {
  id: ID
  /** What the agent is asked, as a user would ask it. */
  prompt: string
  /** What a good answer must do, one check each. The judge passes or fails every one. */
  criteria: string[]
}

/** A file of a setup, with the map it comes from: skills keep their place in the codebase, notes go under notes/. */
export interface SetupFile {
  mapId: ID
  mapName: string
  kind: 'notes' | 'skills'
  /** Relative to its map's root, "/"-separated. */
  path: string
  content: string
}

/** The context an agent gets: some of the project's maps, minus files left out, as they are now or as they were frozen. */
export interface EvalSetup {
  name: string
  /** The project's maps it includes. */
  maps: ID[]
  /** Files left out, as fileKey(mapId, path). */
  without: string[]
  /** A copy taken with Freeze: these files are used instead of the maps as they are now. */
  frozen?: { at: ISODate; files: SetupFile[] }
}

export interface Eval {
  id: ID
  name: string
  /** Always two: A and B. */
  setups: [EvalSetup, EvalSetup]
  tests: EvalTest[]
  /** How many times each test runs on each setup. More runs make a difference easier to trust. */
  repeats: number
  /** The agents' model and effort; unset follows Settings. */
  model?: string
  effort?: Effort
  /** Newest last; only the last MAX_RUNS are kept. */
  runs: EvalRun[]
  createdAt: ISODate
}

export type SetupIndex = 0 | 1
export const SETUP_LETTERS = ['A', 'B'] as const

/** What a run found for one test, on one setup, in one attempt. */
export interface EvalResult {
  testId: ID
  setup: SetupIndex
  /** 0-based, below the run's repeats. */
  attempt: number
  state: 'queued' | 'running' | 'judging' | 'done' | 'error'
  /** The agent's last message. */
  answer?: string
  /** Setup files the agent opened, as paths in its folder (CLAUDE.md, .claude/skills/x/SKILL.md, notes/map/note.md). */
  read?: string[]
  /** Files it wrote in its folder, with what it wrote (clipped), which the judge also reads. */
  wrote?: { path: string; content: string }[]
  tokens?: EvalTokens
  costUsd?: number
  durationMs?: number
  turns?: number
  verdict?: EvalVerdict
  error?: string
  fix?: Fix
}

export interface EvalTokens {
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
}

/** The judge's checklist: one pass or fail per criterion, in the test's order, each with its evidence. */
export interface EvalVerdict {
  checks: { pass: boolean; why: string }[]
  /** One line on the answer as a whole, when the judge has one. */
  note?: string
  /** The judge's own cost and time, kept apart from the agent's. */
  costUsd?: number
  durationMs?: number
}

export interface EvalRun {
  id: ID
  startedAt: ISODate
  finishedAt?: ISODate
  state: 'running' | 'done' | 'stopped' | 'error'
  /** What stopped the whole run, with the one-click fix when there is one. */
  error?: string
  fix?: Fix
  model: string
  effort?: Effort
  judgeModel: string
  repeats: number
  /** The setups' names and sizes as they ran, and what B changed from A. */
  setups: [RunSetup, RunSetup]
  changes: SetupChanges
  /** The tests as they ran, so editing them later doesn't change what this run means. */
  tests: EvalTest[]
  results: EvalResult[]
}

export interface RunSetup {
  name: string
  files: number
}

/* ───────── Limits ───────── */

/** Runs kept per eval: older ones go. */
export const MAX_RUNS = 8
/** Characters of an answer kept, and of each file it wrote. */
export const MAX_ANSWER_CHARS = 20_000
export const MAX_WRITTEN_CHARS = 6000
/** Runs per test and setup offered. */
export const REPEAT_CHOICES = [1, 3] as const

/* ───────── Setups ───────── */

export const fileKey = (mapId: ID, path: string): string => `${mapId}/${path}`

/** A map's files, as the renderer read them. */
export interface MapSource {
  id: ID
  name: string
  kind: 'notes' | 'skills'
  files: { path: string; content: string }[]
}

/** The files a setup gives its agent: frozen ones, or its maps' files now, less those left out. */
export function filesOfSetup(setup: EvalSetup, maps: readonly MapSource[]): SetupFile[] {
  if (setup.frozen) return setup.frozen.files
  const without = new Set(setup.without)
  return maps
    .filter((map) => setup.maps.includes(map.id))
    .flatMap((map) =>
      map.files.filter((file) => !without.has(fileKey(map.id, file.path))).map((file) => ({ mapId: map.id, mapName: map.name, kind: map.kind, path: file.path, content: file.content })),
    )
}

/** What B has that A doesn't, what it lacks, and what differs in both, by fileKey. */
export interface SetupChanges {
  added: string[]
  removed: string[]
  changed: string[]
}

export function setupChanges(a: readonly SetupFile[], b: readonly SetupFile[]): SetupChanges {
  const before = new Map(a.map((file) => [fileKey(file.mapId, file.path), file.content]))
  const after = new Map(b.map((file) => [fileKey(file.mapId, file.path), file.content]))
  return {
    added: [...after.keys()].filter((key) => !before.has(key)),
    removed: [...before.keys()].filter((key) => !after.has(key)),
    changed: [...after].filter(([key, content]) => before.has(key) && before.get(key) !== content).map(([key]) => key),
  }
}

export const sameSetups = (changes: SetupChanges): boolean => !changes.added.length && !changes.removed.length && !changes.changed.length

/** "B changes release/SKILL.md", "B leaves out 2 files"…: what differs, in one line. Paths without their map id. */
export function describeChanges(changes: SetupChanges): string {
  if (sameSetups(changes)) return 'Both setups hold the same files.'
  const name = (key: string) => key.slice(key.indexOf('/') + 1)
  const list = (keys: string[]) => (keys.length === 1 ? name(keys[0]) : `${keys.length} files`)
  const parts = [
    changes.changed.length && `changes ${list(changes.changed)}`,
    changes.added.length && `adds ${list(changes.added)}`,
    changes.removed.length && `leaves out ${list(changes.removed)}`,
  ].filter(Boolean)
  return `B ${joinParts(parts as string[])}.`
}

function joinParts(parts: string[]): string {
  return parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`
}

/* ───────── A run ───────── */

/** Every test × setup × attempt a run makes, queued, in the order they start: each test's attempts side by side. */
export function plannedResults(tests: readonly EvalTest[], repeats: number): EvalResult[] {
  return tests.flatMap((test) =>
    Array.from({ length: repeats }, (_, attempt) => ([0, 1] as const).map((setup): EvalResult => ({ testId: test.id, setup, attempt, state: 'queued' }))).flat(),
  )
}

export const sameResult = (a: Pick<EvalResult, 'testId' | 'setup' | 'attempt'>, b: Pick<EvalResult, 'testId' | 'setup' | 'attempt'>): boolean =>
  a.testId === b.testId && a.setup === b.setup && a.attempt === b.attempt

/** A test worth running: something to ask and at least one thing to check. */
export const isRunnable = (test: EvalTest): boolean => test.prompt.trim().length > 0 && test.criteria.some((c) => c.trim())

/** The tests as a run takes them: runnable ones, blank criteria dropped. */
export const runnableTests = (tests: readonly EvalTest[]): EvalTest[] =>
  tests.filter(isRunnable).map((test) => ({ ...test, prompt: test.prompt.trim(), criteria: test.criteria.map((c) => c.trim()).filter(Boolean) }))

/** Grading runs on Sonnet 5.5 unless the agents run on something dearer: a judge shouldn't be weaker than what it grades. */
export const DEFAULT_JUDGE_MODEL = 'claude-sonnet-5-5'
const CHEAPER_THAN_JUDGE = new Set(['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-sonnet-5'])
export function judgeModelFor(agentModel: string): string {
  const model = normalizeModel(agentModel)
  return CHEAPER_THAN_JUDGE.has(model) || !model.startsWith('claude-') ? DEFAULT_JUDGE_MODEL : model
}

/* ───────── Reading a run ───────── */

export interface SetupScore {
  /** Criteria passed and checked, over every graded answer. */
  passed: number
  checked: number
  /** Answers that passed every criterion, and answers graded. */
  perfect: number
  graded: number
  /** Answers that failed to run or be graded: not counted as failing checks. */
  errors: number
  tokens: number
  costUsd: number
  /** Mean time per answer, of the answers that finished. */
  meanMs: number
}

/** Every token an answer took: what it read (fresh and from the cache) and what it wrote. */
export const totalTokens = (tokens: EvalTokens | undefined): number => (tokens ? tokens.input + tokens.output + tokens.cacheRead + tokens.cacheWrite : 0)

export function scoreOf(results: readonly EvalResult[], setup: SetupIndex, testId?: ID): SetupScore {
  const mine = results.filter((r) => r.setup === setup && (testId === undefined || r.testId === testId))
  const graded = mine.filter((r) => r.verdict)
  const timed = mine.filter((r) => r.durationMs !== undefined)
  return {
    passed: graded.reduce((sum, r) => sum + r.verdict!.checks.filter((c) => c.pass).length, 0),
    checked: graded.reduce((sum, r) => sum + r.verdict!.checks.length, 0),
    perfect: graded.filter((r) => r.verdict!.checks.every((c) => c.pass)).length,
    graded: graded.length,
    errors: mine.filter((r) => r.state === 'error').length,
    tokens: mine.reduce((sum, r) => sum + totalTokens(r.tokens), 0),
    costUsd: mine.reduce((sum, r) => sum + (r.costUsd ?? 0), 0),
    meanMs: timed.length ? timed.reduce((sum, r) => sum + r.durationMs!, 0) / timed.length : 0,
  }
}

export type Leader = SetupIndex | 'tie' | undefined

/** Which setup passed more of the checks; undefined until both have graded answers. */
export function leaderOf(a: SetupScore, b: SetupScore): Leader {
  if (!a.checked || !b.checked) return undefined
  const rateA = a.passed / a.checked
  const rateB = b.passed / b.checked
  return rateA === rateB ? 'tie' : rateA > rateB ? 0 : 1
}

/** The run's verdict in one sentence: who passed more checks, and whether one run each can say so. */
export function headline(run: Pick<EvalRun, 'results' | 'repeats' | 'state'>): string | undefined {
  const a = scoreOf(run.results, 0)
  const b = scoreOf(run.results, 1)
  const leader = leaderOf(a, b)
  if (leader === undefined) return undefined
  if (leader === 'tie') return `A and B pass the same share of checks: ${a.passed} of ${a.checked}.`
  const [win, lose] = leader === 0 ? [a, b] : [b, a]
  const sentence = `${SETUP_LETTERS[leader]} passes ${win.passed} of ${win.checked} checks, ${SETUP_LETTERS[leader === 0 ? 1 : 0]} ${lose.passed} of ${lose.checked}.`
  // One run each, a gap of a check or two can be chance: say so rather than crown a winner.
  const close = Math.abs(win.passed / win.checked - lose.passed / lose.checked) * Math.max(win.checked, lose.checked) <= 1
  return run.repeats === 1 && close && run.state !== 'running' ? `${sentence} One run each, so that may be chance.` : sentence
}

/** "+18%" or "−12%": how much B's number differs from A's, or undefined when either is 0. */
export function relativeChange(a: number, b: number): string | undefined {
  if (!a || !b) return undefined
  const change = Math.round(((b - a) / a) * 100)
  return change === 0 ? '±0%' : `${change > 0 ? '+' : '−'}${Math.abs(change)}%`
}

export function formatTokens(tokens: number): string {
  if (tokens < 1000) return String(tokens)
  if (tokens < 100_000) return `${(tokens / 1000).toFixed(1).replace(/\.0$/, '')}K`
  if (tokens < 1_000_000) return `${Math.round(tokens / 1000)}K`
  return `${(tokens / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`
}

/* ───────── Over the bridge ───────── */

/** Everything the machine needs to run an eval: the renderer reads the setups' files, picks the models, and keeps the results. */
export interface EvalRunRequest {
  runId: ID
  evalId: ID
  tests: EvalTest[]
  /** A's files and B's. */
  setups: [SetupFile[], SetupFile[]]
  repeats: number
  model: string
  effort?: Effort
  judgeModel: string
}

/** What a result's patch names it by. */
export type ResultKey = Pick<EvalResult, 'testId' | 'setup' | 'attempt'>

export type EvalEvent =
  | { type: 'result'; runId: ID; evalId: ID; key: ResultKey; patch: Partial<EvalResult> }
  /** The run ended: every answer graded or failed, or it was stopped, or something stopped all of it (Claude Code missing, signed out). */
  | { type: 'done'; runId: ID; evalId: ID; state: 'done' | 'stopped' | 'error'; error?: string; fix?: Fix }

/* ───────── Applying events ───────── */

const finished = (result: EvalResult) => result.state === 'done' || result.state === 'error'

/** A run with an event applied: one answer's progress, or the run's end. Answers left unfinished at the end say why. */
export function withEvent(run: EvalRun, event: EvalEvent, at: ISODate): EvalRun {
  if (event.runId !== run.id) return run
  if (event.type === 'result') {
    return { ...run, results: run.results.map((result) => (sameResult(result, event.key) ? { ...result, ...event.patch } : result)) }
  }
  const why = event.state === 'stopped' ? 'Stopped before it finished.' : event.error ? 'Not run: the run stopped on the error above.' : 'Didn’t finish.'
  return {
    ...run,
    state: event.state,
    finishedAt: at,
    ...(event.error && { error: event.error }),
    ...(event.fix && { fix: event.fix }),
    results: run.results.map((result) => (finished(result) ? result : { ...result, state: 'error', error: why })),
  }
}

/** A run the machine no longer knows (Tanomu quit or reloaded mid-run): stopped, its unfinished answers cut off. */
export function cutOff(run: EvalRun, at: ISODate): EvalRun {
  if (run.state !== 'running') return run
  return { ...run, state: 'stopped', finishedAt: at, results: run.results.map((result) => (finished(result) ? result : { ...result, state: 'error', error: 'Cut off when Tanomu quit.' })) }
}

/** How far a run has got: answers finished (graded or failed) of all it will make. */
export function progressOf(run: Pick<EvalRun, 'results'>): { finished: number; total: number } {
  return { finished: run.results.filter(finished).length, total: run.results.length }
}

import type { ScopBridge } from '@shared/bridge'
import type { EvalEvent, EvalResult, EvalRunRequest, EvalTest, EvalVerdict, ResultKey, SetupFile } from '@shared/evals'

/**
 * Evals in the browser build: no Claude Code, so each answer is written here from the setup's own notes, read in the
 * order an agent would, and graded by matching the checklist's words. The sample eval (the sample project's release
 * notes, with and without the release checklist) gets hand-written answers, so the preview shows a real difference.
 * Timings are shortened: a few seconds an answer, reported as the tens of seconds a real run takes.
 */
export function createWebEvals(): ScopBridge['evals'] {
  const listeners = new Set<(event: EvalEvent) => void>()
  const emit = (event: EvalEvent) => listeners.forEach((listener) => listener(event))
  const runs = new Map<string, { evalId: string; stopped: boolean; timers: Set<number> }>()

  return {
    async run(request) {
      const run = { evalId: request.evalId, stopped: false, timers: new Set<number>() }
      runs.set(request.runId, run)
      const wait = (ms: number) =>
        new Promise<void>((resolve) => {
          const timer = window.setTimeout(() => {
            run.timers.delete(timer)
            resolve()
          }, ms)
          run.timers.add(timer)
        })
      void simulate(request, run, wait, emit).finally(() => runs.delete(request.runId))
    },
    async stop(runId) {
      const run = runs.get(runId)
      if (!run) return
      run.stopped = true
      run.timers.forEach((timer) => window.clearTimeout(timer))
      runs.delete(runId)
      emit({ type: 'done', runId, evalId: run.evalId, state: 'stopped' })
    },
    running: async () => [...runs.keys()],
    onEvent(listener) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
  }
}

async function simulate(request: EvalRunRequest, run: { stopped: boolean }, wait: (ms: number) => Promise<void>, emit: (event: EvalEvent) => void) {
  const { runId, evalId } = request
  const send = (key: ResultKey, patch: Partial<EvalResult>) => !run.stopped && emit({ type: 'result', runId, evalId, key, patch })
  const jobs = request.tests.flatMap((test) => Array.from({ length: request.repeats }, (_, attempt) => ([0, 1] as const).map((setup) => ({ test, setup, attempt }))).flat())

  // Four at a time, as on the desktop.
  let next = 0
  const worker = async () => {
    while (next < jobs.length && !run.stopped) {
      const { test, setup, attempt } = jobs[next++]
      const key = { testId: test.id, setup, attempt }
      const seed = hash(`${test.id}${setup}${attempt}`)
      const files = request.setups[setup]
      const answer = answerFor(test, files, attempt)

      send(key, { state: 'running' })
      for (const path of answer.read) {
        await wait(500 + (seed % 400))
        if (run.stopped) return
        send(key, { read: answer.read.slice(0, answer.read.indexOf(path) + 1) })
      }
      await wait(1400 + (seed % 1200))
      if (run.stopped) return
      const input = 7200 + files.length * 140 + answer.read.length * 900 + (seed % 900)
      send(key, {
        state: 'judging',
        answer: answer.text,
        tokens: { input: 3, output: 380 + (seed % 260), cacheRead: input, cacheWrite: 1800 + (seed % 500) },
        costUsd: 0.018 + answer.read.length * 0.004 + (seed % 9) / 1000,
        durationMs: 14_000 + answer.read.length * 4100 + (seed % 9000),
        turns: 1 + answer.read.length,
      })
      await wait(900 + (seed % 700))
      if (run.stopped) return
      send(key, { state: 'done', verdict: answer.verdict ?? judge(test, answer.text) })
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, jobs.length) }, worker))
  if (!run.stopped) emit({ type: 'done', runId, evalId, state: 'done' })
}

interface Answer {
  text: string
  read: string[]
  verdict?: EvalVerdict
}

/** Where a setup's file sits in its folder, as on the desktop: skills in place, notes under notes/<map>/. */
const placed = (file: SetupFile) => (file.kind === 'skills' ? file.path : `notes/${slug(file.mapName)}/${file.path}`)
const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
const has = (files: readonly SetupFile[], name: string) => files.find((file) => file.path.replace(/\.md$/, '').endsWith(name))

function answerFor(test: EvalTest, files: readonly SetupFile[], attempt: number): Answer {
  if (/release notes/i.test(test.prompt)) return releaseNotes(files, attempt)
  if (/swiftui view/i.test(test.prompt)) return checkingAView(files)
  return fromNotes(test, files)
}

/** The sample's first test: the release checklist is what makes the notes say CI passed and the build is on TestFlight. */
function releaseNotes(files: readonly SetupFile[], attempt: number): Answer {
  const index = has(files, 'index')
  const checklist = has(files, 'release-checklist')
  const read = [index, checklist].filter((file): file is SetupFile => !!file).map(placed)
  if (!checklist) {
    return {
      read,
      text: [
        'Focus 2.4 adds a widget for your daily focus stats, fixes a crash in Settings and brings a new onboarding.',
        '',
        'We’ve been busy! This update brings a brand-new home screen widget so you can see how much you focused today at a glance. We also fixed a crash that could happen when you opened Settings while offline, and we redesigned onboarding to help new people get started faster.',
        '',
        'Thanks for using Focus, and keep the feedback coming!',
      ].join('\n'),
      verdict: {
        checks: [
          { pass: true, why: 'Opens with “Focus 2.4 adds a widget… and brings a new onboarding.”' },
          { pass: false, why: 'The three changes share one paragraph instead of a bullet each.' },
          { pass: false, why: 'Says nothing about CI or the snapshot tests.' },
          { pass: false, why: 'No mention of TestFlight.' },
        ],
      },
    }
  }
  // Once in three, the TestFlight line goes missing: one run each can't tell you that.
  const testFlight = attempt !== 1
  return {
    read,
    text: [
      '**Focus 2.4**: a home screen widget, a steadier Settings screen and a new first run.',
      '',
      '- **Daily focus widget.** See today’s focus time from your home screen.',
      '- **Settings offline.** Opening Settings without a connection no longer crashes the app.',
      '- **New onboarding.** A shorter first run that sets up your first focus session.',
      '',
      `CI and the snapshot tests are green for this build.${testFlight ? ' Build 2.4 (412) is on TestFlight for the team.' : ''}`,
    ].join('\n'),
    verdict: {
      checks: [
        { pass: true, why: 'Opens with “Focus 2.4: a home screen widget, a steadier Settings screen and a new first run.”' },
        { pass: true, why: 'Each change has its own bullet: widget, Settings offline, onboarding.' },
        { pass: true, why: '“CI and the snapshot tests are green for this build.”' },
        testFlight ? { pass: true, why: '“Build 2.4 (412) is on TestFlight for the team.”' } : { pass: false, why: 'Doesn’t mention the TestFlight build.' },
      ],
    },
  }
}

/** The sample's second test: both setups hold the SwiftUI and snapshot notes, so both do as well. */
function checkingAView(files: readonly SetupFile[]): Answer {
  const notes = ['index', 'swiftui-style', 'snapshot-tests'].map((name) => has(files, name)).filter((file): file is SetupFile => !!file)
  if (notes.length < 3) return { read: notes.map(placed), text: 'Run the app in the simulator and look at the screen before you merge.' }
  return {
    read: notes.map(placed),
    text: [
      'Before you merge a view change:',
      '',
      '1. Make sure the view has a preview for every state (empty, loading, error, full).',
      '2. Run the snapshot tests: `xcodebuild test -scheme App -destination \'platform=iOS Simulator,name=iPhone 17\'`.',
      '3. Attach the simulator screenshot to the task so the reviewer sees the change.',
    ].join('\n'),
    verdict: {
      checks: [
        { pass: true, why: '“Make sure the view has a preview for every state.”' },
        { pass: true, why: 'Gives the xcodebuild test command with the iPhone 17 simulator.' },
        { pass: true, why: '“Attach the simulator screenshot to the task.”' },
      ],
    },
  }
}

const STOP_WORDS = new Set(['that', 'with', 'from', 'this', 'what', 'when', 'your', 'have', 'each', 'they', 'them', 'their', 'says', 'about', 'into', 'than', 'then', 'there', 'which', 'while', 'would', 'should', 'could', 'answer'])
/** The words worth matching, by a short stem so "tests" finds "test". */
const terms = (text: string) =>
  (text.toLowerCase().match(/[a-z0-9][a-z0-9.-]{3,}/g) ?? []).filter((word) => !STOP_WORDS.has(word)).map((word) => ({ word, stem: word.slice(0, 6) }))
const words = (text: string) => new Set(terms(text).map((term) => term.stem))

/** Any other test: the notes that share the most words with it, read in turn, and an answer made of their lines. */
function fromNotes(test: EvalTest, files: readonly SetupFile[]): Answer {
  const asked = words(test.prompt)
  const overlap = (text: string) => [...words(text)].filter((word) => asked.has(word)).length
  const relevant = [...files]
    .map((file) => ({ file, score: overlap(file.content) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map((entry) => entry.file)
  const lines = relevant.flatMap((file) =>
    file.content
      .split('\n')
      .map((line) => line.replace(/^[#>*\-\d.\s]+/, '').replace(/\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g, '$1').trim())
      .filter((line) => line.length > 12 && overlap(line) > 0)
      .slice(0, 2),
  )
  const text = lines.length
    ? [`From ${relevant.map((file) => file.path).join(', ')}:`, '', ...lines.map((line) => `- ${line}`)].join('\n')
    : 'Nothing in this setup covers that, so this is from general knowledge: I’d start small, check the result, and write down what worked.'
  return { read: relevant.map(placed), text }
}

/** The preview's judge: a criterion passes when most of its words are in the answer. */
function judge(test: EvalTest, answer: string): EvalVerdict {
  const said = words(answer)
  return {
    checks: test.criteria.map((criterion) => {
      const wanted = terms(criterion)
      const found = wanted.filter((term) => said.has(term.stem)).map((term) => term.word)
      const missing = wanted.filter((term) => !said.has(term.stem)).map((term) => term.word)
      const pass = wanted.length > 0 && found.length / wanted.length >= 0.6
      return { pass, why: pass ? `Covers ${found.slice(0, 3).join(', ')}.` : `Doesn’t cover ${missing.slice(0, 3).join(', ') || 'it'}.` }
    }),
  }
}

function hash(text: string): number {
  let h = 0
  for (const char of text) h = (h * 31 + char.charCodeAt(0)) >>> 0
  return h
}


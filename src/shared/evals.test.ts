import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  cutOff,
  describeChanges,
  fileKey,
  filesOfSetup,
  formatTokens,
  headline,
  judgeModelFor,
  plannedResults,
  progressOf,
  relativeChange,
  runnableTests,
  sameSetups,
  scoreOf,
  setupChanges,
  withEvent,
  type EvalResult,
  type EvalRun,
  type EvalSetup,
  type MapSource,
  type SetupFile,
} from './evals'

const playbook: MapSource = {
  id: 'm1',
  name: 'iOS playbook',
  kind: 'notes',
  files: [
    { path: 'index.md', content: '# Playbook' },
    { path: 'release-checklist.md', content: '1. Green CI' },
  ],
}
const skills: MapSource = { id: 'm2', name: 'Skills', kind: 'skills', files: [{ path: '.claude/skills/release/SKILL.md', content: 'Write notes' }] }
const setup = (patch: Partial<EvalSetup> = {}): EvalSetup => ({ name: 'A', maps: ['m1', 'm2'], without: [], ...patch })
const file = (mapId: string, path: string, content = path): SetupFile => ({ mapId, mapName: mapId, kind: 'notes', path, content })

test('a setup holds its maps’ files, less the ones left out', () => {
  const files = filesOfSetup(setup({ without: [fileKey('m1', 'release-checklist.md')] }), [playbook, skills])
  assert.deepEqual(
    files.map((f) => `${f.mapName}:${f.path}`),
    ['iOS playbook:index.md', 'Skills:.claude/skills/release/SKILL.md'],
  )
  assert.equal(files[1].kind, 'skills')
})

test('a setup holds only the maps it names', () => {
  assert.deepEqual(
    filesOfSetup(setup({ maps: ['m2'] }), [playbook, skills]).map((f) => f.path),
    ['.claude/skills/release/SKILL.md'],
  )
  assert.deepEqual(filesOfSetup(setup({ maps: [] }), [playbook, skills]), [])
})

test('a frozen setup keeps the files it froze, whatever the maps hold now', () => {
  const frozen = [file('m1', 'index.md', 'old')]
  assert.equal(filesOfSetup(setup({ frozen: { at: '2026-12-06T10:00:00.000Z', files: frozen } }), [playbook]), frozen)
})

test('what B changes from A: added, left out and edited files', () => {
  const a = [file('m1', 'index.md', 'v1'), file('m1', 'gone.md')]
  const b = [file('m1', 'index.md', 'v2'), file('m2', 'new.md')]
  const changes = setupChanges(a, b)
  assert.deepEqual(changes, { added: ['m2/new.md'], removed: ['m1/gone.md'], changed: ['m1/index.md'] })
  assert.equal(sameSetups(changes), false)
  assert.equal(describeChanges(changes), 'B changes index.md, adds new.md and leaves out gone.md.')
})

test('the difference counts files when there are several, and says when there is none', () => {
  const a = [file('m1', 'a.md'), file('m1', 'b.md'), file('m1', 'c.md')]
  assert.equal(describeChanges(setupChanges(a, a.slice(0, 1))), 'B leaves out 2 files.')
  assert.equal(describeChanges(setupChanges(a, a)), 'Both setups hold the same files.')
  assert.equal(sameSetups(setupChanges(a, a)), true)
})

test('a run takes only the tests it can run, trimmed, without blank checks', () => {
  const tests = runnableTests([
    { id: 't1', prompt: '  Write the release notes ', criteria: ['Bullets', ' ', 'Names the build '] },
    { id: 't2', prompt: '', criteria: ['Anything'] },
    { id: 't3', prompt: 'No checks', criteria: [''] },
  ])
  assert.deepEqual(tests, [{ id: 't1', prompt: 'Write the release notes', criteria: ['Bullets', 'Names the build'] }])
})

test('a run plans every test on both setups, each attempt side by side', () => {
  const planned = plannedResults(
    [
      { id: 't1', prompt: 'p', criteria: ['c'] },
      { id: 't2', prompt: 'p', criteria: ['c'] },
    ],
    2,
  )
  assert.deepEqual(
    planned.map((r) => `${r.testId}.${r.attempt}.${r.setup}`),
    ['t1.0.0', 't1.0.1', 't1.1.0', 't1.1.1', 't2.0.0', 't2.0.1', 't2.1.0', 't2.1.1'],
  )
  assert.ok(planned.every((r) => r.state === 'queued'))
})

test('the judge is never weaker than the agents it grades', () => {
  assert.equal(judgeModelFor('claude-haiku-5-5'), 'claude-sonnet-5-5')
  assert.equal(judgeModelFor('sonnet'), 'claude-sonnet-5-5')
  assert.equal(judgeModelFor('claude-opus-5-5'), 'claude-opus-5-5')
  assert.equal(judgeModelFor('qwen3-coder:30b'), 'claude-sonnet-5-5')
})

const graded = (setup: 0 | 1, passes: boolean[], patch: Partial<EvalResult> = {}): EvalResult => ({
  testId: 't1',
  setup,
  attempt: 0,
  state: 'done',
  verdict: { checks: passes.map((pass) => ({ pass, why: '' })) },
  ...patch,
})

test('a setup’s score: checks passed, perfect answers, errors, tokens and time', () => {
  const results = [
    graded(0, [true, false], { tokens: { input: 100, output: 50, cacheRead: 1000, cacheWrite: 0 }, durationMs: 4000, costUsd: 0.01 }),
    graded(0, [true, true], { attempt: 1, durationMs: 2000, costUsd: 0.02 }),
    { testId: 't1', setup: 0, attempt: 2, state: 'error', error: 'Timed out' } satisfies EvalResult,
    graded(1, [true, true]),
  ]
  const score = scoreOf(results, 0)
  assert.equal(score.passed, 3)
  assert.equal(score.checked, 4)
  assert.equal(score.perfect, 1)
  assert.equal(score.graded, 2)
  assert.equal(score.errors, 1)
  assert.equal(score.tokens, 1150)
  assert.equal(score.meanMs, 3000)
  assert.ok(Math.abs(score.costUsd - 0.03) < 1e-9)
  assert.equal(scoreOf(results, 0, 'other').graded, 0)
})

const run = (results: EvalResult[], patch: Partial<EvalRun> = {}): EvalRun => ({
  id: 'r1',
  startedAt: '2026-12-06T10:00:00.000Z',
  state: 'done',
  model: 'claude-sonnet-5-5',
  judgeModel: 'claude-sonnet-5-5',
  repeats: 1,
  setups: [
    { name: 'Before', files: 5 },
    { name: 'After', files: 6 },
  ],
  changes: { added: [], removed: [], changed: [] },
  tests: [{ id: 't1', prompt: 'p', criteria: ['a', 'b', 'c', 'd'] }],
  results,
  ...patch,
})

test('the headline names the setup that passed more checks', () => {
  assert.equal(headline(run([graded(0, [true, false, false, false]), graded(1, [true, true, true, true])])), 'B passes 4 of 4 checks, A 1 of 4.')
})

test('one run each, a gap of one check is called possible chance', () => {
  assert.equal(headline(run([graded(0, [true, true, true, false]), graded(1, [true, true, true, true])])), 'B passes 4 of 4 checks, A 3 of 4. One run each, so that may be chance.')
  // With repeats it is a finding.
  assert.equal(headline(run([graded(0, [true, true, true, false]), graded(1, [true, true, true, true])], { repeats: 3 })), 'B passes 4 of 4 checks, A 3 of 4.')
})

test('a tie, and no headline until both setups have graded answers', () => {
  assert.equal(headline(run([graded(0, [true, false]), graded(1, [false, true])])), 'A and B pass the same share of checks: 1 of 2.')
  assert.equal(headline(run([graded(0, [true]), { testId: 't1', setup: 1, attempt: 0, state: 'running' }])), undefined)
})

test('B’s numbers against A’s, as a signed share', () => {
  assert.equal(relativeChange(100, 118), '+18%')
  assert.equal(relativeChange(100, 88), '−12%')
  assert.equal(relativeChange(100, 100), '±0%')
  assert.equal(relativeChange(0, 10), undefined)
})

test('tokens read the way people say them', () => {
  assert.equal(formatTokens(950), '950')
  assert.equal(formatTokens(12_000), '12K')
  assert.equal(formatTokens(12_400), '12.4K')
  assert.equal(formatTokens(240_000), '240K')
  assert.equal(formatTokens(1_250_000), '1.3M')
})

const queued = (setup: 0 | 1, attempt = 0): EvalResult => ({ testId: 't1', setup, attempt, state: 'queued' })
const AT = '2026-12-06T10:05:00.000Z'

test('a result event patches only its own answer', () => {
  const before = run([queued(0), queued(1)], { state: 'running' })
  const after = withEvent(before, { type: 'result', runId: 'r1', evalId: 'e1', key: { testId: 't1', setup: 1, attempt: 0 }, patch: { state: 'running', read: ['CLAUDE.md'] } }, AT)
  assert.deepEqual(after.results[0], queued(0))
  assert.deepEqual(after.results[1], { ...queued(1), state: 'running', read: ['CLAUDE.md'] })
  assert.equal(withEvent(before, { type: 'result', runId: 'other', evalId: 'e1', key: queued(0), patch: { state: 'done' } }, AT), before)
})

test('the end of a run marks what never finished, and why', () => {
  const before = run([graded(0, [true]), queued(1)], { state: 'running' })
  const stopped = withEvent(before, { type: 'done', runId: 'r1', evalId: 'e1', state: 'stopped' }, AT)
  assert.equal(stopped.state, 'stopped')
  assert.equal(stopped.finishedAt, AT)
  assert.equal(stopped.results[0].state, 'done')
  assert.deepEqual([stopped.results[1].state, stopped.results[1].error], ['error', 'Stopped before it finished.'])

  const failed = withEvent(before, { type: 'done', runId: 'r1', evalId: 'e1', state: 'error', error: 'Claude Code isn’t signed in.', fix: { kind: 'claude-sign-in' } }, AT)
  assert.equal(failed.error, 'Claude Code isn’t signed in.')
  assert.deepEqual(failed.fix, { kind: 'claude-sign-in' })
  assert.equal(failed.results[1].error, 'Not run: the run stopped on the error above.')
})

test('a run cut off by a quit is stopped; a finished one is left alone', () => {
  const running = run([graded(0, [true]), queued(1)], { state: 'running' })
  const cut = cutOff(running, AT)
  assert.equal(cut.state, 'stopped')
  assert.equal(cut.results[1].error, 'Cut off when Tanomu quit.')
  const done = run([graded(0, [true])])
  assert.equal(cutOff(done, AT), done)
})

test('progress counts graded and failed answers', () => {
  assert.deepEqual(progressOf(run([graded(0, [true]), { ...queued(1), state: 'error' }, queued(0, 1), { ...queued(1, 1), state: 'judging' }])), { finished: 2, total: 4 })
})

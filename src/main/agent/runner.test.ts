import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { AgentEvent } from '@shared/bridge'
import { claudeMessage } from './claude-cli'
import { startRun } from './runner'
import { StreamTranslator } from './stream'

// Bundled into out/test before running, so the fixture is found from the repo root.
const FAKE_CLI = 'src/main/agent/__fixtures__/fake-claude.mjs'

function run(prompt: string) {
  const events: AgentEvent[] = []
  let next = 0
  let exited!: () => void
  const done = new Promise<void>((resolve) => (exited = resolve))
  const handle = startRun({
    taskId: 't1',
    runId: 'r1',
    process: { command: process.execPath, args: [FAKE_CLI], stdin: prompt, messages: claudeMessage, cwd: process.cwd(), env: process.env },
    translator: new StreamTranslator({ taskId: 't1', runId: 'r1', agent: { id: 'claude', name: 'Claude' }, newId: () => `e${++next}`, now: () => 'now' }),
    emit: (event) => events.push(event),
    describeSpawnError: (error) => error.message,
    onExit: exited,
  })
  const texts = () => events.flatMap((e) => (e.type === 'entry' && e.entry.kind === 'message' ? [e.entry.text] : []))
  const states = () => events.flatMap((e) => (e.type === 'agent' && e.patch.state ? [e.patch.state] : []))
  return { handle, done, texts, states, events }
}

const waitFor = async (check: () => boolean) => {
  for (let i = 0; i < 200 && !check(); i++) await new Promise((r) => setTimeout(r, 20))
  assert.ok(check(), 'timed out')
}

test('a message sent while the agent runs reaches the same process, and the run settles once', async () => {
  const live = run('hello')
  await waitFor(() => live.texts().includes('echo: hello'))
  assert.equal(live.handle.send('follow-up'), true)
  await live.done
  assert.deepEqual(live.texts(), ['echo: hello', 'echo: follow-up'])
  assert.deepEqual(live.states(), ['running', 'done'], 'no Done between the two turns')
  assert.equal(live.handle.send('late'), false, 'after exit a new run takes over')
})

test('background work keeps the run open, and a message still gets through while it waits', async () => {
  const live = run('bg')
  await waitFor(() => live.texts().includes('started'))
  await new Promise((r) => setTimeout(r, 1800)) // Longer than an idle run is kept open.
  assert.equal(live.handle.send('while you wait'), true)
  await live.done
  assert.deepEqual(live.texts(), ['started', 'echo: while you wait', 'background finished'])
  assert.deepEqual(live.states(), ['running', 'done'])
  assert.ok(live.events.some((e) => e.type === 'status' && e.category === 'review'))
})

test("the agent's own move to Done waits until its run is over", async () => {
  const live = run('bg')
  await waitFor(() => live.texts().includes('started'))
  assert.equal(live.handle.holdFinish({ type: 'status', taskId: 't1', runId: 'r1', category: 'done' }), true)
  await waitFor(() => live.texts().includes('background finished'))
  assert.equal(live.events.filter((e) => e.type === 'status').length, 0, 'nothing moves while it works')
  await live.done
  const statuses = live.events.filter((e) => e.type === 'status')
  assert.deepEqual(statuses.at(-1), { type: 'status', taskId: 't1', runId: 'r1', category: 'done' })
  assert.ok(live.events.some((e) => e.type === 'agent' && e.patch.activity === 'Waiting for background work'))
})

test('a CLI that isn’t there fails the run with the fix that installs it, not a command', async () => {
  const events: AgentEvent[] = []
  let exited!: () => void
  const done = new Promise<void>((resolve) => (exited = resolve))
  startRun({
    taskId: 't1',
    runId: 'r1',
    process: { command: '/nonexistent/claude-for-scop-tests', args: [], stdin: 'hi', cwd: process.cwd(), env: process.env },
    translator: new StreamTranslator({ taskId: 't1', runId: 'r1', agent: { id: 'claude', name: 'Claude' }, newId: () => 'e1', now: () => 'now' }),
    emit: (event) => events.push(event),
    describeSpawnError: (error) => (error.code === 'ENOENT' ? { text: 'Claude Code isn’t installed yet. Tanomu can install it for you, about 90 MB.', fix: { kind: 'claude-install' } } : error.message),
    onExit: exited,
  })
  await done
  const failure = events.find((e) => e.type === 'entry' && e.entry.kind === 'event')
  assert.ok(failure?.type === 'entry' && failure.entry.kind === 'event')
  assert.deepEqual([failure.entry.tone, failure.entry.fix], ['danger', { kind: 'claude-install' }])
})

/** Whether any process is left in the CLI's group (it leads its own, see runner.ts). */
const groupAlive = (pid: number | undefined) => {
  try {
    return !!pid && process.kill(-pid, 0)
  } catch {
    return false
  }
}

test('Stop ends a CLI that ignores SIGINT and the job it started, and the run reads stopped', async () => {
  const live = run('stubborn')
  await waitFor(() => live.texts().includes('working'))
  const started = Date.now()
  await live.handle.stop()
  assert.ok(Date.now() - started < 6000, 'force-killed after the grace period')
  assert.equal(live.states().at(-1), 'stopped')
  assert.equal(live.events.filter((e) => e.type === 'status').length, 0, 'a stopped task stays where it is')
  assert.equal(groupAlive(live.handle.pid), false, 'nothing it started outlives it')
})

test('Stop settles a run whose CLI exited while a job it started still holds its output', async () => {
  const live = run('orphan')
  await new Promise((r) => setTimeout(r, 500))
  const started = Date.now()
  await live.handle.stop()
  assert.ok(Date.now() - started < 1500, 'nothing to wait for: cleaned up at once')
  assert.equal(live.states().at(-1), 'stopped')
  assert.equal(groupAlive(live.handle.pid), false)
})

test('a turn that ends reports it, and the run reads as idle until it is stopped', async () => {
  let turns = 0
  let idleAtTurnEnd: boolean | undefined
  let exited!: () => void
  const done = new Promise<void>((resolve) => (exited = resolve))
  let next = 0
  const handle = startRun({
    taskId: 't1',
    runId: 'r1',
    process: { command: process.execPath, args: [FAKE_CLI], stdin: 'hello', messages: claudeMessage, cwd: process.cwd(), env: process.env },
    translator: new StreamTranslator({ taskId: 't1', runId: 'r1', agent: { id: 'claude', name: 'Claude' }, newId: () => `e${++next}`, now: () => 'now' }),
    emit: () => undefined,
    describeSpawnError: (error) => error.message,
    onTurnEnd: () => {
      turns++
      idleAtTurnEnd ??= handle.idle
    },
    onExit: exited,
  })
  assert.equal(handle.takesMessages, true)
  assert.equal(handle.idle, false)
  await waitFor(() => turns > 0)
  assert.equal(idleAtTurnEnd, true)
  await handle.stop()
  await done
  assert.equal(handle.idle, false)
})

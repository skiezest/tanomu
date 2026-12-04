import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { InterruptedRun } from '@shared/bridge'
import { RunLedger } from './run-ledger'
import { asStopped, ResultHold } from './runner'

/** An in-memory file; `saved` is what a fresh launch would read. */
function memoryStore(initial: InterruptedRun[] | null = null) {
  const store = {
    saved: initial,
    read: async () => store.saved,
    write: async (runs: InterruptedRun[]) => {
      store.saved = runs
    },
  }
  return store
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))
const entry = (taskId: string, runId: string): InterruptedRun => ({ taskId, runId, provider: 'claude', startedAt: '2026-11-12T10:00:00Z' })

test('a run cut off by quitting is handed to the next launch with its session', async () => {
  const store = memoryStore()
  const ledger = new RunLedger(store)
  ledger.begin(entry('t1', 'r1'))
  ledger.session('t1', 'r1', 's1')
  await ledger.quit()
  ledger.end('t1', 'r1') // The quit's SIGINT ends the process.
  await settle()

  const next = new RunLedger(memoryStore(store.saved))
  assert.deepEqual(await next.takeInterrupted(), [{ ...entry('t1', 'r1'), sessionId: 's1' }])
  assert.deepEqual(await next.takeInterrupted(), [], 'handed out once')
})

test('a run that is never ended (force quit) stays recorded', async () => {
  const store = memoryStore()
  const ledger = new RunLedger(store)
  ledger.begin(entry('t1', 'r1'))
  await settle()
  assert.deepEqual(await new RunLedger(memoryStore(store.saved)).takeInterrupted(), [entry('t1', 'r1')])
})

test('a run that finished or was stopped is not resumed', async () => {
  const store = memoryStore()
  const ledger = new RunLedger(store)
  ledger.begin(entry('t1', 'r1'))
  ledger.end('t1', 'r1')
  await settle()
  assert.deepEqual(await new RunLedger(memoryStore(store.saved)).takeInterrupted(), [])
})

test('the end of a replaced run leaves its successor recorded', async () => {
  const store = memoryStore()
  const ledger = new RunLedger(store)
  ledger.begin(entry('t1', 'r1'))
  ledger.begin(entry('t1', 'r2'))
  ledger.end('t1', 'r1')
  ledger.session('t1', 'r1', 'stale')
  await settle()
  assert.deepEqual(store.saved, [entry('t1', 'r2')])
})

test('leftovers stay on disk until handed out, and skip tasks already running again', async () => {
  const store = memoryStore([entry('t1', 'old1'), entry('t2', 'old2')])
  const ledger = new RunLedger(store)
  ledger.begin(entry('t2', 'new2'))
  await settle()
  assert.deepEqual(store.saved, [entry('t1', 'old1'), entry('t2', 'new2')])
  assert.deepEqual(await ledger.takeInterrupted(), [entry('t1', 'old1')])
  await settle()
  assert.deepEqual(store.saved, [entry('t2', 'new2')])
})

test('a missing or broken file means nothing to resume', async () => {
  assert.deepEqual(await new RunLedger(memoryStore()).takeInterrupted(), [])
  const broken = { read: async () => Promise.reject(new Error('bad json')), write: async () => undefined }
  assert.deepEqual(await new RunLedger(broken).takeInterrupted(), [])
})

test('a run Tanomu stopped keeps its card and cost instead of failing to the Inbox', () => {
  const base = { taskId: 't1', runId: 'r1' }
  const failure = { ...base, type: 'entry' as const, entry: { kind: 'event' as const, id: 'e', createdAt: 'x', text: '[ede_diagnostic]', tone: 'danger' as const } }
  assert.deepEqual(asStopped(failure), [])
  assert.deepEqual(asStopped({ ...base, type: 'status', category: 'backlog' }), [])
  assert.deepEqual(asStopped({ ...base, type: 'agent', patch: { state: 'error', finishedAt: 'x', costUsd: 4.37 } }), [{ ...base, type: 'agent', patch: { costUsd: 4.37 } }])
  const tool = { ...base, type: 'agent' as const, patch: { activity: 'Editing' } }
  assert.deepEqual(asStopped(tool), [tool])
})

test('a result is held while the CLI keeps going, and dropped when work resumes', () => {
  const base = { taskId: 't1', runId: 'r1' }
  const done = { ...base, type: 'agent' as const, patch: { state: 'done' as const, finishedAt: 'x', costUsd: 1 } }
  const review = { ...base, type: 'status' as const, category: 'review' as const }
  const tool = { ...base, type: 'agent' as const, patch: { activity: 'Ran ls' } }

  const resumed = new ResultHold()
  assert.deepEqual(resumed.take([done, review]), [{ ...base, type: 'agent', patch: { costUsd: 1 } }], 'cost shows, Review waits')
  assert.deepEqual(resumed.take([tool]), [tool])
  assert.deepEqual(resumed.flush(), [], 'the early result is gone')

  const finished = new ResultHold()
  finished.take([done, review])
  assert.deepEqual(finished.take([]), [], 'an unparsed line changes nothing')
  assert.deepEqual(finished.flush(), [done, review], 'exit delivers it')
})

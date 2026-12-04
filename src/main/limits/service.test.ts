import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { LimitProvider, UsageLimits } from '@shared/limits'
import { CODEX_RUNNING_EVERY_MS, FRESH_MS, IDLE_EVERY_MS, createLimitsService, type Reading } from './service'

const event = (fiveHour: number, status = 'allowed') =>
  JSON.stringify({ type: 'rate_limit_event', rate_limit_info: { status, unifiedWindows: { five_hour: { utilization: fiveHour, resetsAt: 2_000_000, status } } } })

function setup(results: Partial<Record<LimitProvider, Reading>> = {}) {
  let now = 1_000_000_000
  const reads: LimitProvider[] = []
  const sent: UsageLimits[] = []
  const answers: Record<LimitProvider, Reading> = {
    claude: { state: 'ok', windows: [{ id: 'five_hour', label: '5 hours', usedPercent: 10 }, { id: 'seven_day_fable', label: 'Week · Fable', usedPercent: 2 }] },
    codex: { state: 'absent' },
    ...results,
  }
  const reader = (provider: LimitProvider) => async () => {
    reads.push(provider)
    return answers[provider]
  }
  const service = createLimitsService({ claude: reader('claude'), codex: reader('codex') }, (limits) => sent.push(limits), () => now)
  return { service, reads, sent, answers, advance: (ms: number) => (now += ms), now: () => now }
}

test("reads both providers once on start, and tells the window only what changed", async () => {
  const { service, reads, sent } = setup()
  service.start()
  service.shutdown()
  await service.handlers.refresh()
  assert.deepEqual(reads, ['claude', 'codex'])
  assert.equal(sent.length, 2)
  const limits = await service.handlers.read()
  assert.deepEqual(limits.providers.map((p) => [p.provider, p.state]), [['claude', 'ok'], ['codex', 'absent']])
  // Asked again within a minute: nothing is read.
  await service.handlers.refresh()
  assert.equal(reads.length, 2)
  // Unless the user asks.
  await service.handlers.refresh(true)
  assert.equal(reads.length, 4)
  assert.equal(sent.length, 2)
})

test("a run's rate_limit_event updates Claude at once, keeping the windows it doesn't mention", async () => {
  const { service, sent, now } = setup()
  await service.handlers.refresh(true)
  service.observeClaudeLine('{"type":"assistant"}')
  const before = sent.length
  service.observeClaudeLine(event(0.42))
  assert.equal(sent.length, before + 1)
  const claude = (await service.handlers.read()).providers[0]
  assert.deepEqual(claude.windows.map((w) => [w.id, w.usedPercent]), [['five_hour', 42], ['seven_day_fable', 2]])
  assert.equal(claude.readAt, now())
  // The same numbers again aren't news.
  service.observeClaudeLine(event(0.42))
  assert.equal(sent.length, before + 1)
  service.observeClaudeLine(event(1, 'rejected'))
  assert.equal((await service.handlers.read()).providers[0].limited, true)
})

test('live numbers keep Claude from being read; when they stop, it is read again after a while', async () => {
  const { service, reads, advance } = setup()
  await service.handlers.refresh(true)
  reads.length = 0
  advance(IDLE_EVERY_MS - 1000)
  service.observeClaudeLine(event(0.5))
  advance(5000)
  await service.tick()
  // Codex's ten minutes are up; Claude's numbers came from the run a moment ago.
  assert.deepEqual(reads, ['codex'])
  advance(IDLE_EVERY_MS)
  await service.tick()
  assert.deepEqual(reads, ['codex', 'claude', 'codex'])
})

test('Codex is read more often while a Codex run is going, and when one ends', async () => {
  const { service, reads, advance, answers } = setup()
  answers.codex = { state: 'ok', windows: [{ id: 'five_hour', label: '5 hours', usedPercent: 30 }] }
  await service.handlers.refresh(true)
  reads.length = 0
  service.runChanged('codex', true)
  advance(CODEX_RUNNING_EVERY_MS)
  service.observeClaudeLine(event(0.2)) // Claude stays fresh, so only Codex is due.
  await service.tick()
  assert.deepEqual(reads, ['codex'])
  service.runChanged('codex', false)
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(reads, ['codex', 'codex'])
})

test("a provider that can't be read says so instead of keeping old numbers", async () => {
  const { service, answers } = setup()
  await service.handlers.refresh(true)
  answers.claude = { state: 'unreadable', reason: "Couldn't read Claude's usage just now." }
  await service.handlers.refresh(true)
  const claude = (await service.handlers.read()).providers[0]
  assert.deepEqual(claude, { provider: 'claude', state: 'unreadable', windows: [], reason: "Couldn't read Claude's usage just now." })
})

test('a window that reset is read again without waiting', async () => {
  const { service, reads, advance, answers } = setup()
  answers.claude = { state: 'ok', windows: [{ id: 'five_hour', label: '5 hours', usedPercent: 90, resetsAt: 1_000_000_000 + 2 * FRESH_MS }] }
  await service.handlers.refresh(true)
  reads.length = 0
  advance(3 * FRESH_MS)
  await service.tick()
  assert.deepEqual(reads, ['claude'])
})

test("each account's Claude limits are kept apart; the active one's is Claude's entry, and switching shows the other's at once", async () => {
  let active = 'main'
  const reads: string[] = []
  const sent: UsageLimits[] = []
  const used: Record<string, number> = { main: 90, work: 20 }
  const service = createLimitsService(
    {
      claude: async (account) => {
        reads.push(account)
        return { state: 'ok', windows: [{ id: 'five_hour', label: '5 hours', usedPercent: used[account] }] }
      },
      codex: async () => ({ state: 'absent' }),
    },
    (limits) => sent.push(limits),
    () => 1_000_000_000,
    () => ({ ids: ['main', 'work'], active }),
  )
  await service.handlers.refresh(true)
  assert.deepEqual(reads.sort(), ['main', 'work'])
  let limits = await service.handlers.read()
  assert.equal(limits.providers[0].windows[0].usedPercent, 90)
  assert.deepEqual(Object.keys(limits.accounts ?? {}).sort(), ['main', 'work'])
  // A run on Work moves Work's numbers, not Main's.
  service.observeClaudeLine(event(0.3), 'work')
  limits = await service.handlers.read()
  assert.equal(limits.accounts?.work.windows[0].usedPercent, 30)
  assert.equal(limits.providers[0].windows[0].usedPercent, 90)
  // New work moves to Work: the window hears it without reading again.
  active = 'work'
  const before = sent.length
  service.accountsChanged()
  assert.equal(sent.length, before + 1)
  assert.equal(sent.at(-1)?.providers[0].windows[0].usedPercent, 30)
  assert.equal(reads.length, 2)
})

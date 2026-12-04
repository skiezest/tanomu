import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  accountLimits,
  agoPhrase,
  limitResetsAt,
  switchNote,
  usageLine,
  usageSummary,
  claudeUsageAbsent,
  codexLimitsAbsent,
  leftPercent,
  levelOf,
  lowNotice,
  lowestProvider,
  lowNoticeKey,
  mergeWindows,
  parseClaudeUsage,
  parseResetTime,
  providerLevel,
  readClaudeEvent,
  readCodexSnapshot,
  resetPhrase,
  shownProviders,
  tightest,
  tightestProvider,
  untilPhrase,
  windowPhrase,
  type ProviderLimits,
} from './limits'

// Local times, so the tests hold in any time zone.
const NOW = new Date(2026, 10, 21, 19, 5).getTime() // Nov 21, 7:05pm

const EVENT = JSON.stringify({
  type: 'rate_limit_event',
  rate_limit_info: {
    status: 'allowed',
    resetsAt: 1795302000,
    rateLimitType: 'five_hour',
    overageStatus: 'rejected',
    isUsingOverage: false,
    unifiedWindows: {
      five_hour: { utilization: 0.38, resetsAt: 1795302000, status: 'allowed' },
      seven_day: { utilization: 0.56, resetsAt: 1795536000, status: 'allowed' },
      seven_day_oauth_apps: { utilization: 0.1, resetsAt: 1795536000, status: 'allowed' },
    },
  },
  session_id: 'x',
})

test("reads Claude Code's rate_limit_event: each window's use and reset, in ms", () => {
  const reading = readClaudeEvent(EVENT)
  assert.deepEqual(reading, {
    limited: false,
    windows: [
      { id: 'five_hour', label: '5 hours', usedPercent: 38, resetsAt: 1795302000_000 },
      { id: 'seven_day', label: 'Week', usedPercent: 56, resetsAt: 1795536000_000 },
    ],
  })
})

test('other stream lines are ignored, cheaply and safely', () => {
  assert.equal(readClaudeEvent('{"type":"assistant","message":{}}'), undefined)
  assert.equal(readClaudeEvent('{"type":"rate_limit_event"'), undefined)
  assert.equal(readClaudeEvent('{"type":"user","text":"\\"rate_limit_event\\""}'), undefined)
})

test('a rejected window marks Claude as limited, even without utilization', () => {
  const line = JSON.stringify({ type: 'rate_limit_event', rate_limit_info: { status: 'rejected', unifiedWindows: { five_hour: { resetsAt: 1795302000, status: 'rejected' } } } })
  assert.deepEqual(readClaudeEvent(line), { limited: true, windows: [{ id: 'five_hour', label: '5 hours', usedPercent: 100, resetsAt: 1795302000_000 }] })
  const old = JSON.stringify({ type: 'rate_limit_event', rate_limit_info: { status: 'rejected', rateLimitType: 'seven_day', resetsAt: 1795536000 } })
  assert.deepEqual(readClaudeEvent(old)?.windows.map((w) => [w.id, w.usedPercent]), [['seven_day', 100]])
})

const USAGE = `You are currently using your subscription to power your Claude Code usage

Current session: 39% used · resets Nov 22 at 12am (Europe/Paris)
Current week (all models): 57% used · resets Nov 24 at 5:30pm (Europe/Paris)
Current week (Fable): 0% used · resets Nov 24 at 5pm (Europe/Paris)

What's contributing to your usage?
  98%  Run fewer sessions at once · up to 12 at once`

test("reads `claude -p /usage`: the session, the week and each model's week", () => {
  assert.deepEqual(parseClaudeUsage(USAGE, NOW), [
    { id: 'five_hour', label: '5 hours', usedPercent: 39, resetsAt: new Date(2026, 10, 22, 0, 0).getTime() },
    { id: 'seven_day', label: 'Week', usedPercent: 57, resetsAt: new Date(2026, 10, 24, 17, 30).getTime() },
    { id: 'seven_day_fable', label: 'Week · Fable', usedPercent: 0, resetsAt: new Date(2026, 10, 24, 17, 0).getTime() },
  ])
  assert.deepEqual(parseClaudeUsage('Not logged in · Please run /login', NOW), [])
})

test('reset times: a bare time is the next one, a date early in the year read in December is next year', () => {
  assert.equal(parseResetTime('8:40pm', NOW), new Date(2026, 10, 21, 20, 40).getTime())
  assert.equal(parseResetTime('6pm (Europe/Paris)', NOW), new Date(2026, 10, 22, 18, 0).getTime())
  assert.equal(parseResetTime('12pm', NOW), new Date(2026, 10, 22, 12, 0).getTime())
  assert.equal(parseResetTime('Jan 2 at 9am', new Date(2026, 11, 30).getTime()), new Date(2027, 0, 2, 9, 0).getTime())
  assert.equal(parseResetTime('Nov 30', NOW), new Date(2026, 10, 30).getTime())
  assert.equal(parseResetTime('soon', NOW), undefined)
})

test('/usage without a plan: not signed in or on an API key', () => {
  assert.equal(claudeUsageAbsent('Not logged in · Please run /login'), true)
  assert.equal(claudeUsageAbsent('You are currently using an API key'), true)
  assert.equal(claudeUsageAbsent(USAGE), false)
})

test("reads Codex's rate-limit snapshot: windows by their length, resets in seconds", () => {
  const reading = readCodexSnapshot({
    limitId: 'codex',
    primary: { usedPercent: 72.5, windowDurationMins: 300, resetsAt: 1795302000 },
    secondary: { usedPercent: 12, windowDurationMins: 10080, resetsAt: 1795536000 },
    credits: null,
    planType: 'plus',
    rateLimitReachedType: null,
  })
  assert.deepEqual(reading, {
    limited: false,
    windows: [
      { id: 'five_hour', label: '5 hours', usedPercent: 72.5, resetsAt: 1795302000_000 },
      { id: 'seven_day', label: 'Week', usedPercent: 12, resetsAt: 1795536000_000 },
    ],
  })
  // Only one window reported, of another length; a reached limit.
  const other = readCodexSnapshot({ primary: { usedPercent: 100, windowDurationMins: 1440, resetsAt: null }, secondary: null, rateLimitReachedType: 'primary' })
  assert.deepEqual(other, { limited: true, windows: [{ id: 'window_1440', label: 'Day', usedPercent: 100 }] })
  assert.deepEqual(readCodexSnapshot(null), { limited: false, windows: [] })
})

test("Codex's sign-in errors hide it; other errors don't", () => {
  assert.equal(codexLimitsAbsent('codex account authentication required to read rate limits'), true)
  assert.equal(codexLimitsAbsent('connection reset by peer'), false)
})

test('newer readings replace the windows they name and keep the rest, in a fixed order', () => {
  const usage = parseClaudeUsage(USAGE, NOW)
  const live = readClaudeEvent(EVENT)!.windows
  const merged = mergeWindows(usage, live)
  assert.deepEqual(merged.map((w) => [w.id, w.usedPercent]), [['five_hour', 38], ['seven_day', 56], ['seven_day_fable', 0]])
})

test("what's left, the tightest window and the level", () => {
  const five = { id: 'five_hour', label: '5 hours', usedPercent: 83, resetsAt: NOW + 3_600_000 }
  const week = { id: 'seven_day', label: 'Week', usedPercent: 40, resetsAt: NOW + 86_400_000 }
  assert.equal(leftPercent(five, NOW), 17)
  assert.equal(leftPercent({ ...five, usedPercent: 120 }, NOW), 0)
  // Past its reset, a window has started over.
  assert.equal(leftPercent(five, NOW + 3_600_001), 100)
  assert.deepEqual([levelOf(50), levelOf(20), levelOf(6), levelOf(5), levelOf(0)], ['ok', 'low', 'low', 'critical', 'critical'])
  const claude: ProviderLimits = { provider: 'claude', state: 'ok', windows: [week, five] }
  assert.equal(tightest(claude, NOW), five)
  assert.equal(providerLevel(claude, NOW), 'low')
  assert.equal(providerLevel({ ...claude, limited: true }, NOW), 'critical')
  assert.equal(providerLevel({ ...claude, windows: [] }, NOW), 'ok')
})

test('the machine button names only the provider running lowest, and only once one runs low', () => {
  const roomy = { id: 'five_hour', label: '5 hours', usedPercent: 40, resetsAt: NOW + 3_600_000 }
  const low = { ...roomy, usedPercent: 85 }
  const claude: ProviderLimits = { provider: 'claude', state: 'ok', windows: [roomy] }
  const codex: ProviderLimits = { provider: 'codex', state: 'ok', windows: [roomy] }
  assert.equal(lowestProvider([claude, codex], NOW), undefined)
  assert.deepEqual(lowestProvider([claude, { ...codex, windows: [low] }], NOW), { provider: 'codex', level: 'low', left: 15 })
  assert.deepEqual(lowestProvider([{ ...claude, limited: true }, { ...codex, windows: [low] }], NOW), { provider: 'claude', level: 'critical', left: 0 })
  // Numbers that can't be read don't raise an alarm.
  assert.equal(lowestProvider([{ provider: 'claude', state: 'unreadable', windows: [low] }], NOW), undefined)
})

test('the ring shows the provider with the least left, low or not', () => {
  const roomy = { id: 'five_hour', label: '5 hours', usedPercent: 40 }
  const roomier = { id: 'seven_day', label: 'Week', usedPercent: 10 }
  const claude: ProviderLimits = { provider: 'claude', state: 'ok', windows: [roomier, roomy] }
  const codex: ProviderLimits = { provider: 'codex', state: 'ok', windows: [roomier] }
  assert.deepEqual(tightestProvider([claude, codex], NOW), { provider: 'claude', level: 'ok', left: 60 })
  assert.deepEqual(tightestProvider([claude, { ...codex, windows: [{ ...roomy, usedPercent: 85 }] }], NOW), { provider: 'codex', level: 'low', left: 15 })
  // A hit limit is nothing left, even with no window to read.
  assert.deepEqual(tightestProvider([claude, { ...codex, windows: [], limited: true }], NOW), { provider: 'codex', level: 'critical', left: 0 })
  // Nothing to read: no ring.
  assert.equal(tightestProvider([{ provider: 'claude', state: 'ok', windows: [] }, { provider: 'codex', state: 'unreadable', windows: [roomy] }], NOW), undefined)
})

test('only providers that are set up are shown, Claude first', () => {
  const shown = shownProviders({
    providers: [
      { provider: 'codex', state: 'unreadable', windows: [], reason: 'timed out' },
      { provider: 'claude', state: 'absent', windows: [] },
    ],
  })
  assert.deepEqual(shown.map((p) => p.provider), ['codex'])
})

test('words: time until a reset, the reset itself, how fresh the numbers are', () => {
  assert.equal(untilPhrase(30_000), 'under a minute')
  assert.equal(untilPhrase(45 * 60_000), '45m')
  assert.equal(untilPhrase(2 * 3_600_000 + 10 * 60_000), '2h 10m')
  assert.equal(untilPhrase(3 * 86_400_000 + 4 * 3_600_000), '3d 4h')
  assert.equal(resetPhrase(new Date(2026, 10, 21, 20, 40).getTime(), NOW, 'en-US'), '8:40 PM')
  assert.equal(resetPhrase(new Date(2026, 10, 22, 0, 0).getTime(), NOW, 'en-US'), 'tomorrow 12:00 AM')
  assert.equal(resetPhrase(new Date(2026, 10, 24, 17, 0).getTime(), NOW, 'en-US'), 'Tue 5:00 PM')
  assert.equal(resetPhrase(new Date(2026, 11, 2).getTime(), NOW, 'en-US'), 'Dec 2')
  assert.equal(agoPhrase(NOW - 20_000, NOW), 'just now')
  assert.equal(agoPhrase(NOW - 5 * 60_000, NOW), '5 min ago')
  assert.equal(lowNoticeKey('claude', { id: 'five_hour', label: '5 hours', usedPercent: 90, resetsAt: 5 }, 'low'), 'claude:five_hour:5:low')
})

test('what a running-low notice says', () => {
  const five = { id: 'five_hour', label: '5 hours', usedPercent: 85, resetsAt: new Date(2026, 10, 21, 20, 40).getTime() }
  const fable = { id: 'seven_day_fable', label: 'Week · Fable', usedPercent: 97 }
  assert.equal(windowPhrase(five), 'the 5-hour limit')
  assert.equal(windowPhrase({ ...five, id: 'seven_day' }), 'the weekly limit')
  assert.equal(windowPhrase(fable), 'the weekly Fable limit')
  assert.equal(lowNotice('claude', five, NOW).title, 'Claude is running low')
  assert.match(lowNotice('claude', five, NOW).body, /^15% of the 5-hour limit left\. It resets /)
  assert.deepEqual(lowNotice('codex', fable, NOW), { title: 'Codex is almost out', body: '3% of the weekly Fable limit left.' })
  assert.equal(lowNotice('claude', five, NOW, true).title, 'Claude reached the 5-hour limit')
})

test("each account's limits: its own reading, or for the active account the Claude entry", () => {
  const main: ProviderLimits = { provider: 'claude', state: 'ok', windows: [] }
  const work: ProviderLimits = { ...main, readAt: 1 }
  assert.equal(accountLimits({ providers: [main] }, 'main', 'main'), main)
  assert.equal(accountLimits({ providers: [main] }, 'work', 'main'), undefined)
  assert.equal(accountLimits({ providers: [main], accounts: { main, work } }, 'work', 'main'), work)
})

test('an account in a few words for a picker, and when its limit resets', () => {
  const at = (h: number, m = 0) => new Date(2026, 10, 21, h, m).getTime()
  const ok: ProviderLimits = {
    provider: 'claude',
    state: 'ok',
    windows: [
      { id: 'five_hour', label: '5 hours', usedPercent: 62, resetsAt: at(21, 40) },
      { id: 'seven_day', label: 'Week', usedPercent: 44, resetsAt: NOW + 3 * 86_400_000 },
    ],
  }
  assert.deepEqual(usageSummary(ok, NOW), { text: '38% left · 5 hours', level: 'ok', left: 38 })
  const out = { ...ok, limited: true, windows: [{ ...ok.windows[0], usedPercent: 100 }, ok.windows[1]] }
  assert.equal(limitResetsAt(out, NOW), at(21, 40))
  assert.match(usageSummary(out, NOW).text, /^Limit reached · resets 9:40/)
  assert.equal(usageSummary(out, NOW).level, 'critical')
  // Limited with no window used up (a model's week Claude didn't name): the tightest window's reset.
  assert.equal(limitResetsAt({ ...ok, limited: true }, NOW), at(21, 40))
  assert.equal(usageLine(ok, NOW), '5 hours 38% left · Week 56% left')
  // A model's week only once it runs low.
  assert.equal(usageLine({ ...ok, windows: [...ok.windows, { id: 'seven_day_fable', label: 'Week · Fable', usedPercent: 3 }] }, NOW), '5 hours 38% left · Week 56% left')
  assert.equal(usageLine({ ...ok, windows: [...ok.windows, { id: 'seven_day_fable', label: 'Week · Fable', usedPercent: 90 }] }, NOW), '5 hours 38% left · Week 56% left · Week · Fable 10% left')
  assert.match(usageLine(out, NOW), /^Limit reached · resets/)
  assert.equal(usageSummary(undefined, NOW).text, 'Usage not read yet')
  assert.equal(usageSummary({ provider: 'claude', state: 'unreadable', windows: [] }, NOW).text, 'Couldn’t read the usage')
})

test('the line under the accounts: Tanomu never switches by itself, and when the limit resets once it matters', () => {
  const five = { id: 'five_hour', label: '5 hours', usedPercent: 40, resetsAt: NOW + (2 * 60 + 10) * 60_000 }
  const limits: ProviderLimits = { provider: 'claude', state: 'ok', windows: [five] }
  assert.equal(switchNote('Main', limits, NOW), 'Tanomu never switches accounts by itself. New work stays on Main until you pick another.')
  assert.match(switchNote('Main', { ...limits, windows: [{ ...five, usedPercent: 88 }] }, NOW), /^Main has 12% left, and the 5-hour limit resets .+, in 2h 10m\. Tanomu never switches accounts by itself\.$/)
  assert.match(switchNote('Main', { ...limits, limited: true, windows: [{ ...five, usedPercent: 100 }] }, NOW), /^Main is at its limit until .+, in 2h 10m\. Tanomu never switches accounts by itself\. Pick another account for new work, or wait\.$/)
})

import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { AgentRef, ThreadEntry } from '@shared/types'
import { buildFeed, reviewHandover, summarizeWork, type FeedItem } from './feed'
import { buildThread } from './threadModel'

const lead: AgentRef = { id: 'lead', name: 'Agent' }
const helper: AgentRef = { id: 'sub', name: 'Helper', parentId: 'lead' }
let clock = 0
const at = () => new Date(Date.UTC(2026, 10, 12, 12, 0, clock++)).toISOString()

const say = (id: string, text: string): ThreadEntry => ({ kind: 'message', id, createdAt: at(), author: 'agent', agent: lead, text })
const you = (id: string, text: string): ThreadEntry => ({ kind: 'message', id, createdAt: at(), author: 'user', text })
const tool = (id: string, name: string, summary: string, state: 'running' | 'done' | 'error' = 'done', agent = lead): ThreadEntry => ({
  kind: 'tool',
  id,
  createdAt: at(),
  agent,
  tool: name,
  summary,
  state,
})
const shot = (id: string): ThreadEntry => ({
  kind: 'screenshot',
  id,
  createdAt: at(),
  source: 'simulator',
  attachment: { id, name: 'shot.png', mime: 'image/png', size: 1, url: 'data:', kind: 'screenshot', createdAt: at() },
})
const event = (id: string, text: string, tone?: 'success' | 'warning' | 'danger'): ThreadEntry => ({ kind: 'event', id, createdAt: at(), text, ...(tone && { tone }) })
const report = 'Done.\n\n- Built the sheet\n- Checked it on the simulator'

const feed = (entries: ThreadEntry[], live = false, keep?: string) => buildFeed(buildThread(entries), { live, keep })
/** "work[a,b]" for a folded stretch, the key for anything in view. */
const shape = (items: FeedItem[]) => items.map((i) => (i.type === 'work' ? `work[${i.items.map((x) => x.key).join(',')}]` : i.key))

test('tool calls and running notes between two things you see fold into one stretch', () => {
  const items = feed([you('ask', 'Fix it'), say('n1', 'Reading the code.'), tool('t1', 'Read', 'a.ts'), say('n2', 'Now the fix.'), tool('t2', 'Edit', 'a.ts'), shot('s')])
  assert.deepEqual(shape(items), ['ask', 'work[n1,t1,n2,t2]', 's'])
})

test("the agent's last word before something you see stays out of the fold", () => {
  const items = feed([say('n1', 'Building.'), tool('t1', 'Bash', 'make'), say('n2', 'Screenshots are in.'), shot('s')])
  assert.deepEqual(shape(items), ['work[n1,t1]', 'n2', 's'])
})

test('reports, questions you must answer and warnings stay in view', () => {
  const items = feed([tool('t1', 'Bash', 'x'), say('r', report), tool('t2', 'Bash', 'y'), event('w', 'Build failed', 'danger'), say('q', 'Which one?')], false, 'q')
  assert.deepEqual(shape(items), ['work[t1]', 'r', 'work[t2]', 'w', 'q'])
})

test('a neutral event folds with the work around it', () => {
  assert.deepEqual(shape(feed([event('e', 'Created worktree'), tool('t1', 'Bash', 'x'), say('r', report)])), ['work[e,t1]', 'r'])
})

test('notes and events with no calls between them are not folded on their own', () => {
  assert.deepEqual(shape(feed([you('ask', 'Hi'), say('n1', 'Looking.'), event('e', 'Filed by the Delegate'), say('n2', 'Found it.'), shot('s')])), ['ask', 'n1', 'e', 'n2', 's'])
})

test('while the agent works its latest note stays in the live fold', () => {
  const entries = [you('ask', 'Go'), tool('t1', 'Bash', 'x'), say('n1', 'Now the tests.')]
  const live = feed(entries, true)
  assert.deepEqual(shape(live), ['ask', 'work[t1,n1]'])
  assert.equal(live[1].type === 'work' && live[1].live, true)
  assert.deepEqual(shape(feed(entries, false)), ['ask', 'work[t1]', 'n1'])
})

test('a subagent and its calls fold into the stretch it started in', () => {
  const entries: ThreadEntry[] = [
    tool('t1', 'Task', 'Spawn'),
    { kind: 'subagent', id: 'sa', createdAt: at(), agent: helper, task: 'Look', state: 'done', result: 'ok' },
    say('r', report),
    tool('t2', 'Read', 'b.ts', 'done', helper),
  ]
  assert.deepEqual(shape(feed(entries)), ['work[t1,sa]', 'r'])
})

test('the summary counts distinct files, commands and subagents, most telling first', () => {
  const entries: ThreadEntry[] = [
    tool('a', 'Read', 'a.ts'),
    tool('b', 'Read', 'a.ts'),
    tool('c', 'Read', 'b.ts'),
    tool('d', 'Bash', 'npm test'),
    tool('e', 'Bash', 'npm test', 'error'),
    tool('f', 'Edit', 'a.ts'),
    tool('g', 'TodoWrite', 'plan'),
    tool('h', 'mcp__claude_ai_Figma__get_metadata', 'frame'),
    { kind: 'subagent', id: 'sa', createdAt: at(), agent: helper, task: 'Look', state: 'done' },
    tool('i', 'Grep', 'needle', 'done', helper),
  ]
  const summary = summarizeWork(buildThread(entries))
  assert.deepEqual(summary.parts, ['edited 1 file', 'ran 2 commands', 'read 2 files', 'searched once'])
  assert.equal(summary.failed, 1)
  assert.equal(summary.running, false)
  assert.equal(summary.startedAt, entries[0].createdAt)
  assert.equal(summary.endedAt, entries.at(-1)!.createdAt)
})

test('the summary names MCP services and what is running now', () => {
  const summary = summarizeWork(buildThread([tool('a', 'mcp__claude_ai_Figma__get_metadata', 'f'), tool('b', 'mcp__xcode__BuildProject', 'build', 'running')]))
  assert.deepEqual(summary.parts, ['1 Figma call', '1 Xcode call'])
  const tapped = summarizeWork(buildThread([tool('s', 'mcp__xcode__DeviceInteractionStartSession', ''), tool('t', 'mcp__xcode__DeviceInteractionSynthesize', 'tap'), tool('u', 'Mystery', 'x'), tool('v', 'Bash', 'y')]))
  assert.deepEqual(tapped.parts, ['ran 1 command', '1 simulator action'])
  assert.equal(summary.running, true)
  assert.equal(summary.current, 'build')
  const noted = summarizeWork(buildThread([say('n', 'Pulling the Figma frames.\nThen the sheet.'), tool('a', 'Bash', 'x', 'running')]))
  assert.equal(noted.current, 'Pulling the Figma frames.')
})

test("a subagent's notes and reports stay in the fold", () => {
  const sub = (id: string, text: string): ThreadEntry => ({ kind: 'message', id, createdAt: at(), author: 'agent', agent: helper, text })
  assert.deepEqual(shape(feed([tool('t1', 'Bash', 'x'), sub('s1', report), sub('s2', 'Now the catalog.'), shot('s')])), ['work[t1,s1,s2]', 's'])
})

const move = (id: string, to: string): ThreadEntry => ({ kind: 'status', id, createdAt: at(), from: 'working', to, by: 'agent' })

test('the review card follows the latest move into Review, and only that one', () => {
  const entries = [you('ask', 'Fix it'), tool('t1', 'Edit', 'a.ts'), say('r1', report), move('m1', 'review'), you('more', 'Also b.ts'), move('m2', 'working'), tool('t2', 'Edit', 'b.ts'), say('r2', report), move('m3', 'review'), you('thanks', 'Looks good')]
  const handover = reviewHandover(entries, new Set(['review']))
  assert.equal(handover?.id, 'm3')
  const items = buildFeed(buildThread(entries), { live: false, review: handover?.id })
  assert.deepEqual(shape(items), ['ask', 'work[t1]', 'r1', 'm1', 'more', 'm2', 'work[t2]', 'r2', 'm3', 'review:m3', 'thanks'])
})

test('a task that never reached Review has no review card', () => {
  const entries = [you('ask', 'Fix it'), move('m1', 'input')]
  assert.equal(reviewHandover(entries, new Set(['review'])), undefined)
  assert.deepEqual(shape(feed(entries)), ['ask', 'm1'])
})

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import type { AgentEvent } from '@shared/bridge'
import type { ThreadEntry } from '@shared/types'
import { StreamTranslator } from './stream'

// Bundled into out/test before running, so the fixture is found from the repo root.
const FIXTURE = 'src/main/agent/__fixtures__/ios-task.jsonl'
const MAIN = { id: 'claude', name: 'Claude' }

function translator(account?: { id: string; name: string }) {
  let next = 0
  return new StreamTranslator({ taskId: 't1', runId: 'r1', agent: MAIN, newId: () => `e${++next}`, now: () => '2026-11-10T12:00:00.000Z', account })
}

function translate(lines: string[]): AgentEvent[] {
  const parser = translator()
  return lines.flatMap((line) => parser.push(line))
}

const fixtureEvents = () => translate(readFileSync(FIXTURE, 'utf8').split('\n'))
const entries = (events: AgentEvent[]) => events.flatMap((event) => (event.type === 'entry' ? [event.entry] : []))
const ofKind = <K extends ThreadEntry['kind']>(events: AgentEvent[], kind: K) =>
  entries(events).filter((entry): entry is Extract<ThreadEntry, { kind: K }> => entry.kind === kind)

test('captures the session id from the init message', () => {
  const [first] = fixtureEvents()
  assert.deepEqual(first, { type: 'agent', taskId: 't1', runId: 'r1', patch: { sessionId: '5f1c2b9e-8a7d-4e43-9a1f-0c6d2e7b3a11' } })
})

test('turns tool calls into concise tool rows and marks them done or failed', () => {
  const events = fixtureEvents()
  const tools = ofKind(events, 'tool')
  assert.deepEqual(
    tools.map((tool) => tool.summary),
    ['Read ContentView.swift', 'Searched for “OnboardingStep2”', 'Edited StepTwoView.swift', 'Ran xcodebuild test'],
  )
  const states = new Map(events.flatMap((event) => (event.type === 'entry-update' ? [[event.entryId, (event.patch as { state?: string }).state]] : [])))
  assert.deepEqual(tools.map((tool) => states.get(tool.id)), ['done', 'done', 'done', 'error'])
})

test('keeps the latest tool as the card activity', () => {
  const activities = fixtureEvents().flatMap((event) => (event.type === 'agent' && 'activity' in event.patch ? [event.patch.activity] : []))
  assert.equal(activities[0], 'Read ContentView.swift')
  assert.ok(activities.includes('Find onboarding tests'))
  assert.equal(activities.at(-1), undefined, 'activity clears when the run ends')
})

test('attributes subagent work to the subagent and records its result', () => {
  const events = fixtureEvents()
  const [subagent] = ofKind(events, 'subagent')
  assert.equal(subagent.task, 'Find onboarding tests')
  assert.deepEqual(subagent.agent, { id: 'toolu_task', name: 'Explore', parentId: 'claude' })

  const grep = ofKind(events, 'tool').find((tool) => tool.tool === 'Grep')
  assert.deepEqual(grep?.agent, subagent.agent)
  const messages = ofKind(events, 'message')
  assert.deepEqual(messages.map((message) => [message.agent?.id, message.text]), [
    ['claude', "I'll start by finding the onboarding views."],
    ['toolu_task', 'The tests live in OnboardingTests.swift.'],
  ])

  const result = events.find((event) => event.type === 'entry-update' && event.entryId === subagent.id)
  assert.deepEqual(result?.type === 'entry-update' && result.patch, {
    state: 'done',
    finishedAt: '2026-11-10T12:00:00.000Z',
    result: 'Onboarding step 2 is covered by HabitsUITests/OnboardingTests.swift.',
  })
})

test('summarizes shell commands by their gist', () => {
  const [entry] = ofKind(
    translate(['{"type":"assistant","message":{"content":[{"type":"tool_use","id":"b","name":"Bash","input":{"command":"cd Habits && swift test --parallel"}}]},"parent_tool_use_id":null}']),
    'tool',
  )
  assert.equal(entry.summary, 'Ran swift test')
  assert.equal(entry.detail, 'cd Habits && swift test --parallel')
})

test("leaves Tanomu's own tools to the relay", () => {
  assert.ok(ofKind(fixtureEvents(), 'tool').every((tool) => !tool.tool.startsWith('mcp__scop__')))
})

test('finishes as done with cost, without moving a task the agent already sent to review', () => {
  const events = fixtureEvents()
  assert.deepEqual(events.at(-1), {
    type: 'agent',
    taskId: 't1',
    runId: 'r1',
    patch: { state: 'done', finishedAt: '2026-11-10T12:00:00.000Z', costUsd: 0.4213, sessionId: '5f1c2b9e-8a7d-4e43-9a1f-0c6d2e7b3a11', activity: undefined },
  })
  assert.ok(!events.some((event) => event.type === 'status'))
})

test('moves the task to review when the agent finishes without setting a status', () => {
  const events = translate(['{"type":"result","subtype":"success","is_error":false,"total_cost_usd":0.01,"session_id":"s"}'])
  assert.deepEqual(events.at(-1), { type: 'status', taskId: 't1', runId: 'r1', category: 'review' })
})

test('waits for the user when the agent asked for input', () => {
  const events = translate([
    '{"type":"assistant","message":{"content":[{"type":"tool_use","id":"t","name":"mcp__scop__scop_update_status","input":{"category":"input","note":"Primary or secondary style?"}}]},"parent_tool_use_id":null}',
    '{"type":"result","subtype":"success","is_error":false,"session_id":"s"}',
  ])
  assert.equal(events.length, 1)
  assert.equal(events[0].type === 'agent' && events[0].patch.state, 'waiting')
})

test('a run Claude Code refused for want of a sign-in says so once, with a Sign in button', () => {
  // What Claude Code 2.x prints when it isn't signed in: a message it writes itself, then a failed result saying the same.
  const events = translate([
    '{"type":"assistant","message":{"model":"<synthetic>","role":"assistant","content":[{"type":"text","text":"Not logged in · Please run /login"}]},"parent_tool_use_id":null,"session_id":"s","error":"authentication_failed"}',
    '{"type":"result","subtype":"success","is_error":true,"result":"Not logged in · Please run /login","session_id":"s"}',
  ])
  const shown = entries(events)
  assert.equal(shown.length, 1)
  assert.deepEqual(shown[0].kind === 'event' && [shown[0].text, shown[0].tone, shown[0].fix], ['Claude Code isn’t signed in.', 'danger', { kind: 'claude-sign-in' }])
  assert.ok(!shown.some((entry) => 'text' in entry && /\/login/.test(entry.text)))
})

test('a run on another Claude account that needs a sign-in offers that account’s sign-in', () => {
  const parser = translator({ id: 'acct-work', name: 'Work' })
  const events = parser.push('{"type":"result","subtype":"success","is_error":true,"result":"Not logged in · Please run /login","session_id":"s"}')
  const shown = entries(events)
  assert.deepEqual(shown[0].kind === 'event' && [shown[0].text, shown[0].fix], ['Claude Code isn’t signed in on the Work account.', { kind: 'claude-sign-in', account: 'acct-work' }])
})

test('reports failed runs in the thread', () => {
  const events = translate(['{"type":"result","subtype":"error_max_turns","is_error":true,"session_id":"s","total_cost_usd":1.2}'])
  assert.deepEqual(entries(events).map((entry) => entry.kind === 'event' && [entry.text, entry.tone]), [['Run ended: error_max_turns', 'danger']])
  assert.ok(events.some((e) => e.type === 'agent' && e.patch.state === 'error'))
  // Handed back to the Inbox rather than left in Working.
  assert.deepEqual(events.at(-1), { type: 'status', taskId: 't1', runId: 'r1', category: 'backlog' })
})

test("a subagent on a model the user asked for shows that model, and its replies confirm the one it really ran on", () => {
  let next = 0
  const parser = new StreamTranslator({ taskId: 't1', runId: 'r1', agent: MAIN, model: 'claude-opus-5-5', newId: () => `e${++next}`, now: () => 'T' })
  const spawn = (id: string, input: object) => parser.push(JSON.stringify({ type: 'assistant', message: { model: 'claude-opus-5-5', content: [{ type: 'tool_use', id, name: 'Agent', input }] } }))
  const [fable] = ofKind(spawn('u1', { description: 'Second opinion', prompt: 'Review it', subagent_type: 'scop-fable-5-2' }), 'subagent')
  assert.deepEqual(fable.agent, { id: 'u1', name: 'general-purpose', parentId: 'claude', model: 'claude-fable-5-2' })
  const [inherits] = ofKind(spawn('u2', { description: 'Search', prompt: 'Find it', subagent_type: 'Explore' }), 'subagent')
  assert.equal(inherits.agent.model, 'claude-opus-5-5')
  const [alias] = ofKind(spawn('u3', { description: 'Quick', prompt: 'Look', subagent_type: 'general-purpose', model: 'haiku' }), 'subagent')
  assert.equal(alias.agent.model, 'claude-haiku-5-5')

  // Explore actually ran on Haiku: its row is corrected once, not on every message.
  const reply = () => parser.push(JSON.stringify({ type: 'assistant', parent_tool_use_id: 'u2', message: { model: 'claude-haiku-5-5', content: [{ type: 'text', text: 'Found it' }] } }))
  const first = reply().filter((e) => e.type === 'entry-update')
  assert.equal(first.length, 1)
  assert.deepEqual(first[0].type === 'entry-update' && first[0].patch, { agent: { id: 'u2', name: 'Explore', parentId: 'claude', model: 'claude-haiku-5-5' } })
  assert.equal(reply().filter((e) => e.type === 'entry-update').length, 0)
})

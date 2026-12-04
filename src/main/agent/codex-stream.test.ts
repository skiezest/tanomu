import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { AgentEvent } from '@shared/bridge'
import { codexArgs, isLoggedIn } from './codex-cli'
import { CodexTranslator, FAILED_RUN_STATUS, readableError, unwrapShell } from './codex-stream'

const MAIN = { id: 'codex', name: 'Codex' }

function translate(lines: object[], failedStatus?: 'review'): AgentEvent[] {
  let n = 0
  const t = new CodexTranslator({ taskId: 't1', runId: 'r1', agent: MAIN, failedStatus, newId: () => `e${++n}`, now: () => '2026-11-10T00:00:00.000Z' })
  return lines.flatMap((line) => t.push(JSON.stringify(line)))
}

test('captures the thread id as the session', () => {
  assert.deepEqual(translate([{ type: 'thread.started', thread_id: 'th_1' }]), [{ type: 'agent', taskId: 't1', runId: 'r1', patch: { sessionId: 'th_1' } }])
})

test('turns commands into tool rows that finish or fail', () => {
  const item = { id: 'i1', type: 'command_execution', command: "bash -lc 'npm test'", status: 'in_progress', aggregated_output: '' }
  const events = translate([
    { type: 'item.started', item },
    { type: 'item.completed', item: { ...item, status: 'completed', exit_code: 1 } },
  ])
  const row = events.find((e) => e.type === 'entry')
  assert.ok(row?.type === 'entry' && row.entry.kind === 'tool' && row.entry.detail === 'npm test')
  assert.deepEqual(events.at(-1), { type: 'entry-update', taskId: 't1', runId: 'r1', entryId: 'e1', patch: { state: 'error' } })
})

test("leaves Tanomu's own tools to the relay but remembers status moves", () => {
  const events = translate([
    { type: 'item.started', item: { id: 'm1', type: 'mcp_tool_call', server: 'scop', tool: 'scop_update_status', arguments: { category: 'review' }, status: 'in_progress' } },
    { type: 'turn.completed', usage: {} },
  ])
  assert.ok(!events.some((e) => e.type === 'entry'))
  assert.ok(!events.some((e) => e.type === 'status'), 'already handed back for review')
})

test('posts agent messages and moves the task to review when done', () => {
  const events = translate([
    { type: 'item.completed', item: { id: 'a1', type: 'agent_message', text: 'Done: the build is green.' } },
    { type: 'turn.completed', usage: {} },
  ])
  assert.ok(events.some((e) => e.type === 'entry' && e.entry.kind === 'message'))
  assert.deepEqual(events.at(-1), { type: 'status', taskId: 't1', runId: 'r1', category: 'review' })
})

test('reports a failed turn once and hands the task back', () => {
  const events = translate([{ type: 'turn.failed', error: { message: 'Not logged in' } }, { type: 'error', message: 'again' }])
  assert.equal(events.filter((e) => e.type === 'entry').length, 1)
  assert.deepEqual(events.at(-1), { type: 'status', taskId: 't1', runId: 'r1', category: FAILED_RUN_STATUS })
})

test('unwraps the shell Codex runs commands in', () => {
  assert.equal(unwrapShell("bash -lc 'cd app && xcodebuild test'"), 'cd app && xcodebuild test')
  assert.equal(unwrapShell('/bin/zsh -lc "ls"'), 'ls')
  assert.equal(unwrapShell('git status'), 'git status')
})

test('passes Tanomu’s MCP server as config overrides and reads the prompt from stdin', () => {
  const args = codexArgs({ mcpServer: { command: '/App/Tanomu', args: ['mcp.js'], env: { A: '1' } }, permissionMode: 'auto', resumeSessionId: 'th_1' })
  assert.deepEqual(args.slice(0, 3), ['exec', '--json', '--skip-git-repo-check'])
  assert.ok(args.includes('mcp_servers.scop.command="/App/Tanomu"'))
  assert.ok(args.includes('mcp_servers.scop.env={ A = "1" }'))
  assert.deepEqual(args.slice(-3), ['resume', 'th_1', '-'])
})

test('passes the effort as a config override on a new run and on a resume, and nothing without one', () => {
  const mcpServer = { command: '/App/Tanomu', args: [], env: {} }
  for (const resumeSessionId of [undefined, 'th_1']) {
    const args = codexArgs({ mcpServer, permissionMode: 'auto', model: 'gpt-terra', effort: 'ultra', resumeSessionId })
    const at = args.indexOf('model_reasoning_effort="ultra"')
    assert.equal(args[at - 1], '-c')
    // Before the resume subcommand and the prompt, where exec reads its options.
    assert.ok(at < args.indexOf('-', at), String(resumeSessionId))
    if (resumeSessionId) assert.ok(at < args.indexOf('resume'))
  }
  assert.ok(!codexArgs({ mcpServer, permissionMode: 'auto' }).some((arg) => arg.startsWith('model_reasoning_effort')))
})

test('reads codex login status', () => {
  assert.equal(isLoggedIn('Logged in using ChatGPT'), true)
  assert.equal(isLoggedIn('Not logged in'), false)
})

test('an API error body shows its message, not JSON', () => {
  assert.equal(readableError('{"type":"error","status":400,"error":{"type":"invalid_request_error","message":"The model requires a newer version of Codex."}}'), 'The model requires a newer version of Codex.')
  assert.equal(readableError('plain failure'), 'plain failure')
  assert.equal(readableError('{not json'), '{not json')
})

test('a failed review round goes back to Review', () => {
  const events = translate([{ type: 'turn.failed', error: { message: 'boom' } }], 'review')
  assert.deepEqual(events.at(-1), { type: 'status', taskId: 't1', runId: 'r1', category: 'review' })
})

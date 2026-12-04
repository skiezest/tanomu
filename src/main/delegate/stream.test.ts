import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DelegateStream, describeTool } from './stream'

const line = (value: object) => JSON.stringify(value)

test('turns assistant prose into reply text and tool uses into activity', () => {
  const stream = new DelegateStream('t1', 'p')
  const events = [
    line({ type: 'system', subtype: 'init', session_id: 's1' }),
    line({
      type: 'assistant',
      message: {
        content: [
          { type: 'text', text: ' Filing two tasks. ' },
          { type: 'tool_use', id: 'u1', name: 'mcp__scop__scop_create_task', input: { title: 'Fix the crash' } },
        ],
      },
    }),
  ].flatMap((l) => stream.push(l))

  assert.deepEqual(events, [
    { type: 'text', turnId: 't1', projectId: 'p', text: 'Filing two tasks.' },
    { type: 'activity', turnId: 't1', projectId: 'p', activity: 'Creating “Fix the crash”' },
  ])
  assert.equal(stream.sessionId, 's1')
  assert.equal(stream.finished, false)
})

test('reports success and failure at the end of the turn', () => {
  const ok = new DelegateStream('t1', 'p')
  assert.deepEqual(ok.push(line({ type: 'result', subtype: 'success', session_id: 's2' })), [{ type: 'done', turnId: 't1', projectId: 'p', error: undefined }])
  assert.equal(ok.sessionId, 's2')
  assert.equal(ok.finished, true)

  const failed = new DelegateStream('t2', 'p')
  assert.deepEqual(failed.push(line({ type: 'result', subtype: 'error_max_turns', is_error: true })), [
    { type: 'done', turnId: 't2', projectId: 'p', error: 'Run ended: error_max_turns' },
  ])
})

test('a turn refused for want of a sign-in ends with the Sign in fix, not "Please run /login"', () => {
  const stream = new DelegateStream('t3', 'p')
  const notice = stream.push(
    line({ type: 'assistant', message: { model: '<synthetic>', content: [{ type: 'text', text: 'Not logged in · Please run /login' }] }, error: 'authentication_failed', session_id: 's' }),
  )
  assert.deepEqual(notice, [])
  assert.deepEqual(stream.push(line({ type: 'result', subtype: 'success', is_error: true, result: 'Not logged in · Please run /login', session_id: 's' })), [
    { type: 'done', turnId: 't3', projectId: 'p', error: 'Claude Code isn’t signed in.', fix: { kind: 'claude-sign-in' } },
  ])
})

test('skips lines that are not JSON', () => {
  assert.deepEqual(new DelegateStream('t1', 'p').push('warning: something'), [])
})

test('describes each board tool', () => {
  assert.equal(describeTool('mcp__scop__scop_get_state', { focus: 'board' }), 'Looking at the board')
  assert.equal(describeTool('mcp__scop__scop_task_action', { taskKeys: ['SCP-4'], action: 'answer' }), 'Answering SCP-4')
  assert.equal(describeTool('mcp__scop__scop_task_action', { taskKeys: ['SCP-4', 'SCP-5'], action: 'stop' }), 'Stopping SCP-4, SCP-5')
  assert.equal(describeTool('mcp__scop__scop_update_settings', { theme: 'light' }), 'Changing settings')
  assert.equal(describeTool('Edit', { file_path: '/repo/app/package.json' }), 'Editing package.json')
  assert.equal(describeTool('Read', {}), 'Reading the code')
  assert.equal(describeTool('WebSearch', {}), 'Thinking')
})

test("remembers how much context the turn's last call read, for deciding whether to resume", () => {
  const stream = new DelegateStream('t1', 'p')
  assert.equal(stream.contextTokens, undefined)
  const usage = (read: number) => ({ input_tokens: 2, cache_creation_input_tokens: 1000, cache_read_input_tokens: read })
  stream.push(line({ type: 'assistant', message: { usage: usage(30_000), content: [{ type: 'text', text: 'Looking.' }] } }))
  stream.push(line({ type: 'assistant', message: { usage: usage(31_000), content: [{ type: 'text', text: 'Done.' }] } }))
  // Claude Code's own synthetic messages carry no usage and change nothing.
  stream.push(line({ type: 'assistant', message: { model: '<synthetic>', content: [{ type: 'text', text: 'x' }] } }))
  assert.equal(stream.contextTokens, 32_002)
})

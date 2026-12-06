import assert from 'node:assert/strict'
import { test } from 'node:test'
import { AGENT_TOOLS, EVAL_RUN_SETTINGS, agentArgs, judgeArgs } from './args'

const after = (args: string[], flag: string) => args[args.indexOf(flag) + 1]

test('an eval’s agent is kept to its folder: its own tools, no MCP servers, only the folder’s settings', () => {
  const args = agentArgs({ model: 'claude-sonnet-5-5', effort: 'high', notes: '# Notes' })
  assert.equal(after(args, '--output-format'), 'stream-json')
  assert.equal(after(args, '--model'), 'claude-sonnet-5-5')
  assert.equal(after(args, '--effort'), 'high')
  assert.equal(after(args, '--permission-mode'), 'acceptEdits')
  assert.equal(after(args, '--tools'), AGENT_TOOLS.join(','))
  assert.ok(args.includes('--strict-mcp-config'))
  assert.ok(args.includes('--no-session-persistence'))
  assert.equal(after(args, '--setting-sources'), 'project')
  assert.equal(after(args, '--append-system-prompt'), '# Notes')
  assert.deepEqual(JSON.parse(after(args, '--settings')), EVAL_RUN_SETTINGS)
})

test('no shell, web or subagents for the agent', () => {
  for (const tool of ['Bash', 'WebFetch', 'WebSearch', 'Task', 'Agent']) assert.ok(!AGENT_TOOLS.includes(tool), tool)
})

test('bundled skills stay out, so only the setup’s skills differ between A and B', () => {
  assert.equal(EVAL_RUN_SETTINGS.disableBundledSkills, true)
})

test('without notes or effort, neither flag is passed', () => {
  const args = agentArgs({ model: 'claude-opus-5-5' })
  assert.ok(!args.includes('--append-system-prompt'))
  assert.ok(!args.includes('--effort'))
})

test('the judge has no tools, its own system prompt and a schema for its verdict', () => {
  const args = judgeArgs({ model: 'claude-sonnet-5-5', effort: 'medium' })
  assert.equal(after(args, '--output-format'), 'json')
  assert.equal(after(args, '--tools'), '')
  assert.match(after(args, '--system-prompt'), /checklist/)
  assert.deepEqual(JSON.parse(after(args, '--json-schema')).required, ['checks'])
  assert.ok(args.includes('--strict-mcp-config'))
})

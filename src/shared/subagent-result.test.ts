import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cleanSubagentResult, summaryLine } from './subagent-result'

const raw = `This agent trimmed 4 comments across 2 files.

- Kept the one on the retry loop
agentId: a1b2c3d4 (for resuming to continue this agent's work if needed)
<usage>total_tokens: 18234
tool_uses: 12
duration_ms: 48211</usage>`

test('strips the agentId line and usage block', () => {
  assert.equal(cleanSubagentResult(raw), 'This agent trimmed 4 comments across 2 files.\n\n- Kept the one on the retry loop')
})

test('summary is the first readable line, without markdown', () => {
  assert.equal(summaryLine(raw), 'This agent trimmed 4 comments across 2 files.')
  assert.equal(summaryLine('## **Done**: see [the PR](https://x)\nmore'), 'Done: see the PR')
  assert.equal(summaryLine('agentId: x\n<usage>tool_uses: 1</usage>'), '')
})

test('summary is clipped to one short line', () => {
  const line = summaryLine('word '.repeat(60), 40)
  assert.equal(line.length, 40)
  assert.ok(line.endsWith('…'))
})

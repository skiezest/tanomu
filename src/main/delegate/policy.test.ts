import assert from 'node:assert/strict'
import { test } from 'node:test'
import { delegateRunPolicy } from './policy'

test('without a project folder the Delegate is read-only', () => {
  const policy = delegateRunPolicy(undefined)
  assert.equal(policy.permissionMode, 'manual')
  for (const tool of ['Edit', 'Write', 'MultiEdit', 'Bash', 'Task', 'Agent', 'Workflow']) assert.ok(policy.disallowedTools.includes(tool), tool)
  assert.deepEqual(policy.allowedTools, [])
})

test('in a project folder it may edit there and run read-only commands, never subagents', () => {
  const policy = delegateRunPolicy('/Users/alex/code/app')
  assert.equal(policy.permissionMode, 'acceptEdits')
  assert.ok(!policy.disallowedTools.includes('Edit'))
  // Workflow starts agents as well, so it is off with them.
  for (const tool of ['Task', 'Agent', 'Workflow']) assert.ok(policy.disallowedTools.includes(tool), tool)
  assert.ok(policy.allowedTools.includes('Bash(git status:*)'))
  assert.ok(!policy.allowedTools.some((tool) => /rm|git (?:push|commit|reset|checkout|branch)/.test(tool)))
  // `rg --pre <program>` runs any program, so search is the Grep tool's job.
  assert.ok(!policy.allowedTools.some((tool) => /\b(rg|grep)\b/.test(tool)))
})

test('answering another Delegate it reads and runs read-only commands, but never edits', () => {
  const policy = delegateRunPolicy('/Users/alex/code/app', { peer: true })
  assert.equal(policy.permissionMode, 'manual')
  for (const tool of ['Edit', 'Write', 'MultiEdit', 'Task', 'Agent', 'Workflow']) assert.ok(policy.disallowedTools.includes(tool), tool)
  assert.ok(policy.allowedTools.includes('Bash(git log:*)'))
  // With no folder it stays read-only, as for any turn.
  assert.ok(delegateRunPolicy(undefined, { peer: true }).disallowedTools.includes('Bash'))
})

test("the Delegate carries no tools for talking to other Claude sessions or reporting a code review: it can't use them", () => {
  for (const folder of [undefined, '/Users/alex/code/app']) {
    const off = delegateRunPolicy(folder).disallowedTools
    for (const tool of ['ListAgents', 'SendMessage', 'ReportFindings']) assert.ok(off.includes(tool), tool)
  }
})

test('without the board it reads the code and its history, and writes notes only through its map tools', () => {
  const policy = delegateRunPolicy('/Users/alex/code/app', { scope: 'maps' })
  assert.equal(policy.permissionMode, 'manual')
  for (const tool of ['Edit', 'Write', 'MultiEdit', 'Task', 'Agent', 'Workflow']) assert.ok(policy.disallowedTools.includes(tool), tool)
  assert.ok(policy.allowedTools.includes('Bash(git log:*)'))
  assert.ok(delegateRunPolicy(undefined, { scope: 'maps' }).disallowedTools.includes('Bash'))
})

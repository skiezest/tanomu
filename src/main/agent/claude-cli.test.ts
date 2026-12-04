import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { delegateRunPolicy } from '../delegate/policy'
import { UNUSABLE_TOOLS, claudeArgs, effortEnv, readRunSetup } from './claude-cli'

const base = { systemPrompt: 's', mcpConfig: {}, permissionMode: 'auto' as const }

/** The value after a flag, split the way Claude Code reads a comma list. */
function listAfter(args: string[], flag: string): string[] {
  const index = args.indexOf(flag)
  assert.ok(index >= 0, `${flag} is passed`)
  return args[index + 1].split(',')
}

test('every run turns off the tools that cannot work under Tanomu, so their definitions stop riding on each request', () => {
  const denied = listAfter(claudeArgs(base), '--disallowedTools')
  for (const tool of ['AskUserQuestion', 'Artifact', 'ScheduleWakeup', 'ShareOnboardingGuide', 'SendFeedback']) assert.ok(denied.includes(tool), tool)
  assert.deepEqual(denied, UNUSABLE_TOOLS)
})

test('the tools task agents use stay on: subagents, workflows, skills and the scop tools', () => {
  const args = claudeArgs(base)
  const denied = listAfter(args, '--disallowedTools')
  for (const tool of ['Agent', 'Workflow', 'Skill', 'Bash', 'Read', 'Edit', 'ToolSearch', 'Monitor']) assert.ok(!denied.includes(tool), tool)
  assert.deepEqual(listAfter(args, '--allowedTools'), ['mcp__scop'])
})

test("a run's own off-list adds to the unusable tools, each named once", () => {
  const policy = delegateRunPolicy('/Users/alex/code/app')
  const denied = listAfter(claudeArgs({ ...base, disallowedTools: [...policy.disallowedTools, 'Artifact'] }), '--disallowedTools')
  for (const tool of [...UNUSABLE_TOOLS, ...policy.disallowedTools]) assert.ok(denied.includes(tool), tool)
  assert.equal(denied.length, new Set(denied).size)
})

test('passes an effort only when the run has one (a model without effort levels gets none)', () => {
  const args = claudeArgs({ ...base, effort: 'high' })
  assert.deepEqual(args.slice(args.indexOf('--effort'), args.indexOf('--effort') + 2), ['--effort', 'high'])
  assert.ok(!claudeArgs(base).includes('--effort'))
})

test("Tanomu's effort also goes in the environment, where a level from the user's shell would otherwise beat --effort", () => {
  const shell = { PATH: '/usr/bin', CLAUDE_CODE_EFFORT_LEVEL: 'xhigh' }
  assert.deepEqual(effortEnv(shell, 'medium'), { PATH: '/usr/bin', CLAUDE_CODE_EFFORT_LEVEL: 'medium' })
  assert.equal(shell.CLAUDE_CODE_EFFORT_LEVEL, 'xhigh', 'the shell environment is left as it was')
  // A model without effort levels: nothing to pass.
  assert.equal(effortEnv(shell, undefined), shell)
})

test('passes per-run settings and a compaction window only when the run has them', () => {
  const args = claudeArgs({ ...base, settings: { disableClaudeAiConnectors: true }, compactWindow: 250_000 })
  assert.deepEqual(JSON.parse(args[args.indexOf('--settings') + 1]), { disableClaudeAiConnectors: true })
  assert.equal(args[args.indexOf('--autocompact') + 1], '250000')
  assert.ok(!claudeArgs(base).includes('--settings'))
  assert.ok(!claudeArgs(base).includes('--autocompact'))
})

test("reads the user's and the codebase's plugins, and Claude Code's compaction window for the model", async () => {
  const config = await mkdtemp(join(tmpdir(), 'scop-config-'))
  const repo = await mkdtemp(join(tmpdir(), 'scop-repo-'))
  try {
    await writeFile(join(config, 'settings.json'), JSON.stringify({ enabledPlugins: { 'vercel@m': true, 'off@m': false }, modelSettings: { 'claude-opus-5-5': { autoCompactWindow: 400_000 } } }))
    await mkdir(join(repo, '.claude'))
    await writeFile(join(repo, '.claude', 'settings.json'), JSON.stringify({ enabledPlugins: { 'swift-lsp@m': true } }))
    await writeFile(join(repo, '.claude', 'settings.local.json'), JSON.stringify({ enabledPlugins: { 'vercel@m': true } }))
    assert.deepEqual(await readRunSetup({ CLAUDE_CONFIG_DIR: config }, repo, 'claude-opus-5-5'), { userPlugins: ['vercel@m'], codebasePlugins: ['swift-lsp@m', 'vercel@m'], compactWindow: 400_000 })
    // A codebase without Claude Code settings, and no user settings: nothing found.
    assert.deepEqual(await readRunSetup({ CLAUDE_CONFIG_DIR: join(config, 'missing') }, config, 'claude-opus-5-5'), { userPlugins: [], codebasePlugins: [], compactWindow: undefined })
  } finally {
    await rm(config, { recursive: true, force: true })
    await rm(repo, { recursive: true, force: true })
  }
})

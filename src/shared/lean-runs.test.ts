import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CLAUDE_AI_SKILLS, DEFAULT_DELEGATE_MODEL, DEFAULT_SUBAGENT_MODEL, delegateFallbackModel, TASK_COMPACT_WINDOW, claudeCompactWindow, delegateRunSettings, enabledPlugins, leanRun, runCompactWindow, subagentModel, taskRunSettings } from './lean-runs'
import { modelSubagents } from './models'

const userPlugins = ['vercel@claude-plugins-official', 'context7@claude-plugins-official', 'swift-lsp@claude-plugins-official']

test("a task run leaves out the user's claude.ai connectors and plugins, keeping the ones its codebase turns on", () => {
  const settings = taskRunSettings({ userPlugins, codebasePlugins: ['swift-lsp@claude-plugins-official', 'code-simplifier@claude-plugins-official'] }, undefined)
  assert.equal(settings?.disableClaudeAiConnectors, true)
  assert.deepEqual(settings?.enabledPlugins, { 'vercel@claude-plugins-official': false, 'context7@claude-plugins-official': false })
})

test("claude.ai's skills stay listed, by name only", () => {
  const overrides = taskRunSettings({ userPlugins: [], codebasePlugins: [] }, 'codebase')?.skillOverrides as Record<string, string>
  assert.ok(CLAUDE_AI_SKILLS.includes('anthropic-skills:pdf'))
  for (const skill of CLAUDE_AI_SKILLS) assert.equal(overrides[skill], 'name-only', skill)
})

test('without user plugins nothing is switched off, and a project that keeps every add-on gets no settings at all', () => {
  assert.equal(taskRunSettings({ userPlugins: [], codebasePlugins: [] }, undefined)?.enabledPlugins, undefined)
  assert.equal(taskRunSettings({ userPlugins, codebasePlugins: [] }, 'all'), undefined)
})

test('reads the plugins a settings file turns on, ignoring ones it turns off and broken files', () => {
  assert.deepEqual(enabledPlugins({ enabledPlugins: { 'a@m': true, 'b@m': false, 'c@m': 'yes' } }), ['a@m'])
  assert.deepEqual(enabledPlugins(undefined), [])
  assert.deepEqual(enabledPlugins({ enabledPlugins: ['a@m'] }), [])
})

test('task conversations compact at 250K, unless Claude Code already compacts sooner or the user keeps its setting', () => {
  assert.equal(runCompactWindow(undefined, 400_000), TASK_COMPACT_WINDOW)
  assert.equal(runCompactWindow(undefined, undefined), TASK_COMPACT_WINDOW)
  assert.equal(runCompactWindow(undefined, 200_000), undefined, 'an earlier window of their own is left alone')
  assert.equal(runCompactWindow(300_000, 400_000), 300_000)
  assert.equal(runCompactWindow('claude', 400_000), undefined)
  assert.equal(runCompactWindow(50_000, undefined), 100_000, 'Claude Code takes no less than 100K')
})

test("Claude Code's own window is the model's, else the general one", () => {
  const settings = { autoCompactWindow: 300_000, modelSettings: { 'claude-opus-5-5': { autoCompactWindow: 400_000 } } }
  assert.equal(claudeCompactWindow(settings, 'claude-opus-5-5'), 400_000)
  assert.equal(claudeCompactWindow(settings, 'opus'), 400_000, 'an alias is the model it names')
  assert.equal(claudeCompactWindow(settings, 'claude-sonnet-5-5'), 300_000)
  assert.equal(claudeCompactWindow({}, 'claude-opus-5-5'), undefined)
  assert.equal(claudeCompactWindow('nonsense', 'claude-opus-5-5'), undefined)
})

test('subagents move to the cheaper model only when it is cheaper than the task’s own', () => {
  assert.equal(subagentModel(undefined, 'claude-opus-5-5'), DEFAULT_SUBAGENT_MODEL)
  assert.equal(subagentModel(undefined, 'claude-fable-5-2'), DEFAULT_SUBAGENT_MODEL)
  assert.equal(subagentModel(undefined, 'claude-sonnet-5-5'), undefined, 'a Sonnet task keeps its subagents as they are')
  assert.equal(subagentModel(undefined, 'claude-haiku-5-5'), undefined, 'a Haiku task never gets dearer subagents')
  assert.equal(subagentModel('claude-haiku-5-5', 'claude-sonnet-5-5'), 'claude-haiku-5-5')
  assert.equal(subagentModel('haiku', 'claude-opus-5-5'), 'claude-haiku-5-5', 'an alias is the model it names')
  assert.equal(subagentModel('inherit', 'claude-opus-5-5'), undefined)
})

test('a lean Opus run: Explore on Sonnet beside the model subagents, general-purpose through the environment, add-ons out, 250K', () => {
  const run = leanRun({ userPlugins, codebasePlugins: [], compactWindow: 400_000 }, {}, 'claude-opus-5-5')
  assert.deepEqual(Object.keys(run.agents).sort(), [...Object.keys(modelSubagents()), 'Explore'].sort())
  assert.equal(run.agents.Explore.model, 'claude-sonnet-5-5')
  assert.equal(run.agents.Explore.omitClaudeMd, true)
  for (const tool of ['Edit', 'Write', 'NotebookEdit', 'Agent']) assert.ok(run.agents.Explore.disallowedTools?.includes(tool), `Explore stays read-only: ${tool}`)
  assert.deepEqual(run.env, { CLAUDE_CODE_SUBAGENT_MODEL: 'claude-sonnet-5-5' })
  assert.equal(run.subagentModel, 'claude-sonnet-5-5')
  assert.equal(run.compactWindow, 250_000)
  assert.equal(run.settings?.disableClaudeAiConnectors, true)
})

test("with every lever turned back, a run is what Claude Code would do on its own, plus Tanomu's model subagents", () => {
  const run = leanRun({ userPlugins, codebasePlugins: [], compactWindow: 400_000 }, { subagentModel: 'inherit', compactAt: 'claude', addOns: 'all' }, 'claude-opus-5-5')
  assert.deepEqual(run.agents, modelSubagents())
  assert.deepEqual(run.env, {})
  assert.equal(run.settings, undefined)
  assert.equal(run.compactWindow, undefined)
  assert.equal(run.subagentModel, undefined)
})

test("a task run loads only the claude.ai connectors its project uses, and every add-on still goes when the project keeps them all", () => {
  const found = { userPlugins: [], codebasePlugins: [] }
  const settings = taskRunSettings(found, undefined, { use: ['Slack'], all: ['Slack', 'Notion', 'Figma'] })
  assert.equal(settings?.disableClaudeAiConnectors, undefined)
  assert.deepEqual(settings?.deniedMcpServers, [{ serverName: 'claude.ai Notion' }, { serverName: 'claude.ai Figma' }])
  assert.equal(taskRunSettings(found, 'all', { use: ['Slack'], all: ['Slack'] }), undefined)
  const run = leanRun(found, { claudeAi: { use: ['Notion'], all: ['Slack', 'Notion'] } }, 'claude-opus-5-5')
  assert.deepEqual(run.settings?.deniedMcpServers, [{ serverName: 'claude.ai Slack' }])
})

test("a Delegate turn leaves out the user's plugins and Claude Code's bundled skills, keeping the codebase's own and the project's claude.ai connectors", () => {
  const settings = delegateRunSettings({ userPlugins, codebasePlugins: ['swift-lsp@claude-plugins-official'] }, { use: ['Slack'], all: ['Slack', 'Notion'] })
  assert.deepEqual(settings.enabledPlugins, { 'vercel@claude-plugins-official': false, 'context7@claude-plugins-official': false })
  assert.equal(settings.disableBundledSkills, true)
  assert.deepEqual(settings.deniedMcpServers, [{ serverName: 'claude.ai Notion' }])
  assert.equal((settings.skillOverrides as Record<string, string>)['anthropic-skills:pdf'], 'name-only')
  // Without connectors of its own, every claude.ai connector stays out.
  assert.equal(delegateRunSettings({ userPlugins: [], codebasePlugins: [] }).disableClaudeAiConnectors, true)
})

test("the Delegate runs on Sonnet 5.5 unless Settings' model is cheaper or local", () => {
  assert.equal(DEFAULT_DELEGATE_MODEL, 'claude-sonnet-5-5')
  assert.equal(delegateFallbackModel(undefined), 'claude-sonnet-5-5')
  assert.equal(delegateFallbackModel('claude-opus-5-5'), 'claude-sonnet-5-5')
  assert.equal(delegateFallbackModel('claude-fable-5-2'), 'claude-sonnet-5-5')
  assert.equal(delegateFallbackModel('claude-haiku-5-5'), 'claude-haiku-5-5')
})

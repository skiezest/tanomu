import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  atLeast,
  isLocalModel,
  localDescription,
  localLabel,
  localLimits,
  localModelId,
  localRunEnv,
  localRunNotes,
  parseLocalModel,
  runningModels,
  runtimeUrl,
  tokensLabel,
  withLocalEnv,
  type LocalModel,
} from './local-models'
import { SET_UP_LOCAL, labelOf, modelChoices, ownModelFor, resolveModel } from './models'
import { effortsFor, runEffort } from './effort'
import { leanRun } from './lean-runs'

const coder: LocalModel = { id: localModelId('ollama', 'qwen3-coder:30b'), runtime: 'ollama', name: 'qwen3-coder:30b', contextLength: 262_144, tools: true }
const gemma: LocalModel = { id: localModelId('ollama', 'gemma3:4b'), runtime: 'ollama', name: 'gemma3:4b', contextLength: 131_072, tools: false }

test('a local model id carries its runtime and the name the runtime knows it by, colons and slashes included', () => {
  assert.equal(coder.id, 'local:ollama/qwen3-coder:30b')
  assert.deepEqual(parseLocalModel(coder.id), { runtime: 'ollama', name: 'qwen3-coder:30b' })
  assert.deepEqual(parseLocalModel('local:lmstudio/qwen/qwen3-coder-30b'), { runtime: 'lmstudio', name: 'qwen/qwen3-coder-30b' })
  assert.equal(parseLocalModel('local:nowhere/x'), undefined)
  assert.equal(parseLocalModel('claude-opus-5-5'), undefined)
  assert.ok(isLocalModel(coder.id))
  assert.ok(!isLocalModel('claude-opus-5-5'))
})

test('a local model is labelled by its own name, without :latest or its publisher folder', () => {
  assert.equal(localLabel('local:ollama/llama3.2:latest'), 'llama3.2')
  assert.equal(localLabel('local:lmstudio/qwen/qwen3-coder-30b'), 'qwen3-coder-30b')
  assert.equal(labelOf(coder.id), 'qwen3-coder:30b')
})

test('Claude Code runs local models, so they count as a Claude pick and never as a Codex one', () => {
  assert.equal(ownModelFor(coder.id, 'claude'), coder.id)
  assert.equal(ownModelFor(coder.id, 'codex'), undefined)
  assert.equal(resolveModel('claude', coder.id, 'claude-sonnet-5-5'), coder.id)
  assert.equal(resolveModel('claude', undefined, coder.id), coder.id)
})

test('Tanomu sets no effort for a local model', () => {
  assert.deepEqual(effortsFor(coder.id), [])
  assert.equal(runEffort(coder.id, 'max'), undefined)
})

test('the model menu lists running local models under a Local heading, after the Claude ones', () => {
  const rows = modelChoices('claude', 'claude-opus-5-5', false, [coder, gemma])
  const local = rows.filter((row) => isLocalModel(row.value))
  assert.deepEqual(local.map((row) => row.label), ['qwen3-coder:30b', 'gemma3:4b'])
  assert.equal(local[0].section, 'Local')
  assert.equal(local[1].section, undefined)
  assert.equal(local[0].description, 'Ollama · 256K context · tools')
  assert.equal(local[1].description, 'Ollama · 128K context · no tools: text only')
  // Local rows take no number keys: those stay on the Claude models.
  assert.equal(local[0].key, undefined)
})

test('with no runtime running the menu offers to set one up; before looking it shows nothing local', () => {
  const rows = modelChoices('claude', 'claude-opus-5-5', false, [])
  assert.equal(rows.at(-1)?.value, SET_UP_LOCAL)
  assert.equal(rows.at(-1)?.section, 'Local')
  assert.ok(!modelChoices('claude', 'claude-opus-5-5').some((row) => row.value === SET_UP_LOCAL))
  assert.deepEqual(modelChoices('codex', 'gpt-5-codex', false, [coder]).map((r) => r.value), ['gpt-5-codex'])
})

test('the local model in use stays listed when its runtime has stopped, and says so', () => {
  const rows = modelChoices('claude', coder.id, false, [])
  const row = rows.find((r) => r.value === coder.id)
  assert.equal(row?.description, 'Not running')
  assert.ok(!rows.some((r) => r.value === SET_UP_LOCAL))
  // It isn't also listed among the Claude models.
  assert.equal(rows.filter((r) => r.value === coder.id).length, 1)
})

test('limits are said plainly: no tools, and a context too small for an agent', () => {
  assert.deepEqual(localLimits(coder), [])
  assert.deepEqual(localLimits(gemma).map((l) => [l.tone, l.short]), [['danger', 'No tools']])
  const tiny: LocalModel = { ...coder, contextLength: 8192 }
  assert.deepEqual(localLimits(tiny).map((l) => [l.tone, l.short]), [['danger', '8K context']])
  assert.match(localDescription(tiny), /8K context, too small/)
  const small: LocalModel = { ...coder, contextLength: 40_960 }
  assert.deepEqual(localLimits(small).map((l) => [l.tone, l.short]), [['warning', '40K context']])
  // Unknown is unknown: nothing promised, nothing claimed.
  assert.deepEqual(localLimits({ id: 'local:custom/x', runtime: 'custom', name: 'x' }), [])
})

test("a run on Ollama also warns that Ollama's own context setting may be shorter", () => {
  assert.match(localRunNotes(coder)[0].text, /Ollama runs models at the context length set in its own settings/)
  assert.ok(!localRunNotes(gemma).some((n) => n.short === 'Ollama context'))
  assert.deepEqual(localRunNotes({ ...coder, runtime: 'lmstudio' }), [])
})

test("a local run's environment points every model alias at the local model and drops cloud settings", () => {
  const env = localRunEnv('http://localhost:11434', coder)
  assert.equal(env.ANTHROPIC_BASE_URL, 'http://localhost:11434')
  for (const key of ['ANTHROPIC_MODEL', 'ANTHROPIC_DEFAULT_OPUS_MODEL', 'ANTHROPIC_DEFAULT_SONNET_MODEL', 'ANTHROPIC_DEFAULT_HAIKU_MODEL', 'CLAUDE_CODE_SUBAGENT_MODEL']) assert.equal(env[key], 'qwen3-coder:30b', key)
  assert.equal(env.ANTHROPIC_API_KEY, '')
  assert.ok(env.ANTHROPIC_AUTH_TOKEN)
  assert.equal(env.CLAUDE_CODE_MAX_CONTEXT_TOKENS, '262144')
  assert.equal(env.CLAUDE_CODE_MAX_OUTPUT_TOKENS, '32000')
  assert.equal(localRunEnv('http://x', { ...coder, contextLength: 40_960 }).CLAUDE_CODE_MAX_OUTPUT_TOKENS, '10240')
  assert.equal(localRunEnv('http://x', { name: 'x' }).CLAUDE_CODE_MAX_CONTEXT_TOKENS, undefined)
  const merged = withLocalEnv({ PATH: '/bin', CLAUDE_CODE_OAUTH_TOKEN: 'secret', CLAUDE_CODE_EFFORT_LEVEL: 'max', CLAUDE_CODE_USE_BEDROCK: '1' }, env)
  assert.equal(merged.PATH, '/bin')
  assert.equal(merged.CLAUDE_CODE_OAUTH_TOKEN, undefined)
  assert.equal(merged.CLAUDE_CODE_EFFORT_LEVEL, undefined)
  assert.equal(merged.CLAUDE_CODE_USE_BEDROCK, undefined)
})

test("a local task run gets no Claude subagents and no cheaper-model swap", () => {
  const lean = leanRun({ userPlugins: [], codebasePlugins: [] }, {}, coder.id)
  assert.deepEqual(lean.agents, {})
  assert.deepEqual(lean.env, {})
  assert.equal(lean.subagentModel, undefined)
  assert.equal(lean.compactWindow, undefined)
})

test('runtime URLs: defaults, overrides, and no trailing slash or /v1', () => {
  assert.equal(runtimeUrl('ollama', undefined), 'http://localhost:11434')
  assert.equal(runtimeUrl('lmstudio', { lmstudioUrl: 'http://mini.local:1234/' }), 'http://mini.local:1234')
  assert.equal(runtimeUrl('custom', { customUrl: 'http://localhost:8080/v1' }), 'http://localhost:8080')
  assert.equal(runtimeUrl('custom', undefined), '')
})

test('only running runtimes contribute models', () => {
  const models = runningModels({
    runtimes: [
      { id: 'ollama', name: 'Ollama', url: '', state: 'running', models: [coder] },
      { id: 'lmstudio', name: 'LM Studio', url: '', state: 'stopped', models: [gemma] },
    ],
  })
  assert.deepEqual(models, [coder])
  assert.deepEqual(runningModels(undefined), [])
})

test('versions and token counts read the way people say them', () => {
  assert.ok(atLeast('0.15.2', '0.14.0'))
  assert.ok(atLeast('0.14.0', '0.14.0'))
  assert.ok(!atLeast('0.13.5', '0.14.0'))
  assert.ok(atLeast('0.14.1-rc0', '0.14.0'))
  assert.equal(tokensLabel(131_072), '128K')
  assert.equal(tokensLabel(40_960), '40K')
  assert.equal(tokensLabel(1_048_576), '1M')
})

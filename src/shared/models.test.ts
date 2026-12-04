import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CLAUDE_MODELS, DEFAULT_CLAUDE_MODEL, MORE_MODELS, labelOf, modelChoices, modelOfSubagent, modelSubagents, ownModelFor, resolveModel, subagentFor } from './models'

test("a task's own model only applies to the provider that understands it", () => {
  assert.equal(ownModelFor('opus', 'claude'), 'opus')
  assert.equal(ownModelFor('claude-sonnet-5-5', 'claude'), 'claude-sonnet-5-5')
  assert.equal(ownModelFor('opus', 'codex'), undefined)
  assert.equal(ownModelFor('gpt-5-codex', 'codex'), 'gpt-5-codex')
  assert.equal(ownModelFor('gpt-5-codex', 'claude'), undefined)
  assert.equal(ownModelFor(undefined, 'claude'), undefined)
})

test('every run names a real model: its own, else Settings, else the default; aliases become versions', () => {
  assert.equal(resolveModel('claude', undefined, undefined), DEFAULT_CLAUDE_MODEL)
  assert.equal(resolveModel('claude', undefined, 'sonnet'), 'claude-sonnet-5-5')
  assert.equal(resolveModel('claude', 'claude-haiku-5-5', 'sonnet'), 'claude-haiku-5-5')
  assert.equal(resolveModel('claude', 'gpt-5-codex', undefined), DEFAULT_CLAUDE_MODEL)
  assert.equal(resolveModel('codex', undefined, undefined), undefined)
  assert.equal(resolveModel('codex', 'opus', 'gpt-5-codex'), 'gpt-5-codex')
})

test('labels carry the version', () => {
  assert.equal(labelOf('opus'), 'Opus 5.5')
  assert.equal(labelOf('claude-fable-5-2'), 'Fable 5.2')
  assert.equal(labelOf('claude-sonnet-4-5-20250929'), 'Sonnet 4.5')
  assert.equal(labelOf('claude-opus-4'), 'Opus 4')
  assert.equal(labelOf('gpt-5-codex'), 'gpt-5-codex')
})

test('the picker lists the main models with number keys, then More models', () => {
  const rows = modelChoices('claude', DEFAULT_CLAUDE_MODEL)
  assert.deepEqual(rows.map((r) => r.label), ['Opus 5.5', 'Sonnet 5.5', 'Haiku 5.5', 'More models'])
  assert.deepEqual(rows.map((r) => r.key), ['1', '2', '3', undefined])
  assert.equal(rows.at(-1)?.value, MORE_MODELS)
  const open = modelChoices('claude', DEFAULT_CLAUDE_MODEL, true)
  assert.deepEqual(open.map((r) => r.label), ['Opus 5.5', 'Sonnet 5.5', 'Haiku 5.5', 'Fable 5.2', 'Opus 5', 'Opus 4.8'])
  assert.equal(open[3].key, '4')
  // A model behind More models, or one Scop doesn't know, is shown when it is the one in use.
  assert.ok(modelChoices('claude', 'claude-fable-5-2').some((r) => r.value === 'claude-fable-5-2'))
  assert.equal(modelChoices('claude', 'claude-sonnet-4-5').at(-2)?.label, 'Sonnet 4.5')
  assert.deepEqual(modelChoices('codex', undefined), [])
})

test('every model has a subagent that runs on it, and its name maps back', () => {
  const agents = modelSubagents()
  assert.equal(agents['scop-fable-5-2'].model, 'claude-fable-5-2')
  assert.equal(Object.keys(agents).length, 6)
  for (const [name, definition] of Object.entries(agents)) assert.equal(modelOfSubagent(name), definition.model)
  assert.equal(subagentFor('haiku'), 'scop-haiku-5-5')
  assert.equal(modelOfSubagent('Explore'), undefined)
})

test("each listed model's description fits on its one-line row beside the name", () => {
  // The model menu cuts a longer one off with an ellipsis rather than widening.
  for (const model of CLAUDE_MODELS) assert.ok((model.description?.length ?? 0) <= 30, `${model.label}: "${model.description}"`)
})

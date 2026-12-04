import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CODEX_FALLBACK_LEVELS, codexEffortArgs, codexEffortLabel, codexEffortOptions, codexRunEffort, codexShownEffort, parseCodexCatalog, type CodexCatalog } from './codex-effort'
import { effortMenu, optionLabel } from './effort-menu'
import { runEffort } from './effort'

const level = (effort: string, description = `${effort} words`) => ({ effort, description })
const CACHE = JSON.stringify({
  models: [
    { slug: 'gpt-terra', display_name: 'GPT-Terra', default_reasoning_level: 'medium', supported_reasoning_levels: ['low', 'medium', 'high', 'xhigh', 'max', 'ultra'].map((e) => level(e)) },
    { slug: 'gpt-old', display_name: 'GPT-Old', default_reasoning_level: 'low', supported_reasoning_levels: ['minimal', 'low', 'medium', 'high'].map((e) => level(e)) },
    // A level Scop doesn't know yet is left out; a model without a slug is skipped.
    { slug: 'gpt-next', supported_reasoning_levels: [level('low'), level('hyper')] },
    { display_name: 'Nameless' },
  ],
})
const CATALOG = parseCodexCatalog(CACHE, 'model = "gpt-terra"\n')

test("reads Codex's models, their levels and defaults, and config.toml's model and effort", () => {
  assert.deepEqual(CATALOG.models.map((m) => [m.slug, m.label, m.defaultLevel, m.levels.map((l) => l.effort)]), [
    ['gpt-terra', 'GPT-Terra', 'medium', ['low', 'medium', 'high', 'xhigh', 'max', 'ultra']],
    ['gpt-old', 'GPT-Old', 'low', ['minimal', 'low', 'medium', 'high']],
    ['gpt-next', 'gpt-next', undefined, ['low']],
  ])
  assert.equal(CATALOG.model, 'gpt-terra')
  assert.equal(CATALOG.effort, undefined)

  const config = parseCodexCatalog(undefined, `# mine\nmodel = 'gpt-old'\nmodel_reasoning_effort = "high"\n\n[profiles.fast]\nmodel_reasoning_effort = "low"\n`)
  assert.deepEqual(config, { models: [], model: 'gpt-old', effort: 'high' })
  // Missing or broken files give an empty catalog, never an error.
  assert.deepEqual(parseCodexCatalog('{nope', 'model_reasoning_effort = "loud"'), { models: [] })
})

test("a Codex model offers its own levels in Codex's names; an unknown one the common four", () => {
  assert.deepEqual(codexEffortOptions(CATALOG, 'gpt-old').map((o) => o.label), ['Minimal', 'Low', 'Medium', 'High'])
  assert.deepEqual(codexEffortOptions(CATALOG, 'gpt-terra').map((o) => o.label), ['Low', 'Medium', 'High', 'Extra high', 'Max', 'Ultra'])
  // Without a model from Scop, the levels are those of the model config.toml names.
  assert.deepEqual(codexEffortOptions(CATALOG, undefined).map((o) => o.value), ['low', 'medium', 'high', 'xhigh', 'max', 'ultra'])
  assert.deepEqual(codexEffortOptions(CATALOG, 'gpt-unlisted').map((o) => o.value), CODEX_FALLBACK_LEVELS)
  assert.deepEqual(codexEffortOptions({ models: [] }, undefined).map((o) => o.value), CODEX_FALLBACK_LEVELS)
  // Codex's catalog words become a sentence.
  assert.equal(codexEffortOptions(CATALOG, 'gpt-old')[0].description, 'minimal words.')
  assert.equal(codexEffortLabel('xhigh'), 'Extra high')
})

test('Codex gets the first pick as a level its model takes, and nothing without one', () => {
  assert.equal(codexRunEffort(CATALOG, 'gpt-terra', 'ultra', 'low'), 'ultra')
  assert.equal(codexRunEffort(CATALOG, 'gpt-terra', undefined, 'low'), 'low')
  // Nothing picked: Codex keeps config.toml's level or its model's default, as before Scop had effort.
  assert.equal(codexRunEffort(CATALOG, 'gpt-terra'), undefined)
  assert.equal(codexRunEffort(CATALOG, 'gpt-terra', 'loud'), undefined)
  // A level the model lacks runs at the nearest below; one under its lowest at its lowest.
  assert.equal(codexRunEffort(CATALOG, 'gpt-old', 'max'), 'high')
  assert.equal(codexRunEffort(CATALOG, 'gpt-terra', 'minimal'), 'low')
  assert.equal(codexRunEffort(CATALOG, 'gpt-old', 'none'), 'minimal')
})

test("what a Codex run shows without a pick: config.toml's level, else the model's default, else Medium", () => {
  assert.equal(codexShownEffort(CATALOG, 'gpt-terra', 'xhigh'), 'xhigh')
  assert.equal(codexShownEffort(CATALOG, 'gpt-old'), 'low')
  assert.equal(codexShownEffort({ ...CATALOG, effort: 'high' }, 'gpt-old'), 'high')
  assert.equal(codexShownEffort({ ...CATALOG, effort: 'ultra' }, 'gpt-old'), 'high')
  assert.equal(codexShownEffort({ models: [] }, 'gpt-unlisted'), 'medium')
})

test("a level maps to each CLI's arguments", () => {
  assert.deepEqual(codexEffortArgs('xhigh'), ['-c', 'model_reasoning_effort="xhigh"'])
  assert.deepEqual(codexEffortArgs('minimal'), ['-c', 'model_reasoning_effort="minimal"'])
  assert.deepEqual(codexEffortArgs(undefined), [])
  // A task's Codex pick on Claude Code: Ultra runs at Max, Minimal at Low.
  assert.equal(runEffort('claude-opus-5-5', 'ultra'), 'max')
  assert.equal(runEffort('claude-opus-5-5', 'minimal'), 'low')
})

test("the model menu's row uses each CLI's levels and names", () => {
  const claude = effortMenu('claude', 'claude-opus-4-6', CATALOG, 'xhigh', undefined)
  assert.deepEqual(claude?.options.map((o) => o.value), ['low', 'medium', 'high', 'max'])
  assert.equal(claude?.level, 'high')
  assert.equal(claude?.defaultLevel, 'high')
  assert.equal(effortMenu('claude', 'claude-haiku-4-5', CATALOG, 'max', undefined), undefined)

  const catalog: CodexCatalog = { ...CATALOG, effort: 'high' }
  const codex = effortMenu('codex', 'gpt-old', catalog, undefined, 'minimal')
  assert.deepEqual(codex?.options.map((o) => o.label), ['Minimal', 'Low', 'Medium', 'High'])
  assert.equal(codex?.level, 'minimal')
  assert.equal(codex && optionLabel(codex), 'Minimal')
  // No pick anywhere: the row shows the level Codex will use.
  assert.equal(effortMenu('codex', undefined, catalog, undefined, undefined)?.level, 'high')
})

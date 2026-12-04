import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DEFAULT_EFFORT, EFFORTS, effortLabel, effortsFor, pickedEffort, runEffort } from './effort'

test("a run gets its own effort, else Settings', else High, with nothing set anywhere", () => {
  assert.equal(DEFAULT_EFFORT, 'high')
  assert.equal(runEffort('claude-opus-5-5', 'low', 'max'), 'low')
  assert.equal(runEffort('claude-opus-5-5', undefined, 'medium'), 'medium')
  assert.equal(runEffort('claude-opus-5-5', undefined, undefined), 'high')
  assert.equal(runEffort('claude-opus-5-5'), 'high')
  // A level a newer Scop stored, or a typo, never reaches the CLI.
  assert.equal(runEffort('claude-opus-5-5', 'extreme', 'medium'), 'medium')
  assert.equal(runEffort('claude-opus-5-5', 'extreme', 'nope'), 'high')
})

test("every model Tanomu lists has the five levels; older ones only Claude Code's", () => {
  for (const model of ['claude-opus-5-5', 'opus', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-fable-5-2', 'claude-opus-5', 'claude-opus-4-8', 'claude-unknown-9']) {
    assert.deepEqual(effortsFor(model), ['low', 'medium', 'high', 'xhigh', 'max'], model)
  }
  assert.deepEqual(effortsFor('claude-sonnet-4-6'), ['low', 'medium', 'high', 'max'])
  assert.deepEqual(effortsFor('claude-haiku-4-5-20251001'), [])
})

test("a level the model lacks runs at the nearest one below it; a model without effort gets none", () => {
  assert.equal(runEffort('claude-opus-4-6', 'xhigh'), 'high')
  assert.equal(runEffort('claude-opus-4-6', undefined, 'max'), 'max')
  assert.equal(runEffort('claude-haiku-4-5-20251001', 'max'), undefined)
  assert.equal(runEffort('claude-haiku-4-5'), undefined)
})

test('picking what would run anyway clears the pick, so it follows the level above again', () => {
  assert.equal(pickedEffort('high', 'high'), undefined)
  assert.equal(pickedEffort('medium', 'high'), 'medium')
  assert.equal(pickedEffort('high', undefined), 'high')
  assert.equal(effortLabel('xhigh'), 'Extra high')
})

test("each level's note fits the model menu's one line, with room for Default after it", () => {
  // The menu is 320px wide; past about 38 characters the note wraps and the section grows.
  for (const choice of EFFORTS) assert.ok(choice.description.length <= 38, `${choice.label}: "${choice.description}"`)
})

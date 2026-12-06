import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { MapHealth } from '@/features/maps/health'
import { emptyStateRows, healthSuggestions } from './suggestions'

const HEALTHY: MapHealth = { notes: 4, links: 3, missing: [], undescribed: [], empty: [], orphans: [], duplicates: [], unlinked: [], lint: [] }
const EXAMPLES = ['What’s missing from our skills?', 'Find notes that say the same thing', 'Write a skill for how we release']

test('a healthy map suggests nothing, and the examples stay as they are', () => {
  assert.deepEqual(healthSuggestions('Skills', HEALTHY), [])
  assert.deepEqual(emptyStateRows([], EXAMPLES).map((r) => r.label), EXAMPLES)
})

test('gaps come first, most useful first, and name the map in what they ask', () => {
  const health: MapHealth = {
    ...HEALTHY,
    undescribed: ['.claude/skills/a/SKILL.md', '.claude/skills/b/SKILL.md'],
    orphans: ['lonely.md'],
    lint: [{ path: '.claude/skills/c/SKILL.md', problems: ['x'] }, { path: 'CLAUDE.md', problems: ['y'] }],
  }
  assert.deepEqual(healthSuggestions('Skills', health), [
    { label: 'Describe the 2 skills with no description', prompt: 'Describe the 2 skills with no description in Skills' },
    { label: 'Fix the skill agents may skip', prompt: 'Fix the skill agents may skip in Skills' },
  ])
})

test('the map’s rows take the first places, and the last example always stays', () => {
  const one = [{ label: 'Link the note nothing points to', prompt: 'Link the note nothing points to in Notes' }]
  assert.deepEqual(emptyStateRows(one, EXAMPLES).map((r) => r.label), ['Link the note nothing points to', 'Find notes that say the same thing', 'Write a skill for how we release'])
  const two = [...one, { label: 'Merge 2 sets of notes that look alike', prompt: '…' }]
  assert.deepEqual(emptyStateRows(two, EXAMPLES).map((r) => r.label), ['Link the note nothing points to', 'Merge 2 sets of notes that look alike', 'Write a skill for how we release'])
})

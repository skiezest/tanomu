import assert from 'node:assert/strict'
import { test } from 'node:test'
import { nextCheckpoint } from './columns'
import { openSuggestions, parseSuggestions, withCheckpoints } from './process'
import type { Status } from './types'

const column = (id: string, category: Status['category'], instructions?: string): Status => ({ id, name: id, category, color: 'gray', instructions })

test('reads the columns from the scan answer, fenced or bare, dropping malformed ones', () => {
  const answer = 'Here they are:\n```json\n{"columns":[{"name":" PR media ","instructions":"Run /create-pr","sources":["a.md",3],"why":"Reviewers see it"},{"name":"","instructions":"x"},{"name":"Nope"}]}\n```'
  assert.deepEqual(parseSuggestions(answer), [{ name: 'PR media', instructions: 'Run /create-pr', sources: ['a.md'], why: 'Reviewers see it' }])
  assert.equal(parseSuggestions('{"columns":[{"name":"QA","instructions":"Test it"}]}')[0].name, 'QA')
  assert.throws(() => parseSuggestions('I could not find a process.'))
})

test('offers only steps the board lacks and the user has not turned down, matching names loosely', () => {
  const steps = ['Quality pass', 'PR media', 'Draft PR'].map((name) => ({ name, instructions: 'x', sources: [] }))
  const open = openSuggestions(steps, [{ name: 'quality-pass' }], ['draft pr'])
  assert.deepEqual(open.map((s) => s.name), ['PR media'])
})

test('new checkpoints go after the last agent column, in order, so finished work passes them before Review', () => {
  const board = [column('inbox', 'backlog'), column('working', 'active'), column('qa', 'active', 'Test'), column('needs', 'input'), column('review', 'review'), column('done', 'done')]
  const added = [column('quality', 'active', 'Run /quality-pass'), column('media', 'active', 'Screenshots in the PR')]
  const next = withCheckpoints(board, added)
  assert.deepEqual(next.map((s) => s.id), ['inbox', 'working', 'qa', 'quality', 'media', 'needs', 'review', 'done'])
  assert.equal(nextCheckpoint(next, 'qa')?.id, 'quality')
  assert.equal(nextCheckpoint(next, 'quality')?.id, 'media')
})

test('a board without agent columns gets the checkpoints before its first column after the work', () => {
  const next = withCheckpoints([column('inbox', 'backlog'), column('review', 'review')], [column('media', 'active', 'x')])
  assert.deepEqual(next.map((s) => s.id), ['inbox', 'media', 'review'])
})

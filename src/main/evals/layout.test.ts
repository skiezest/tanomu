import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { SetupFile } from '@shared/evals'
import { layoutSetup, notesContext } from './layout'

const note = (mapId: string, mapName: string, path: string, content = `# ${path}`): SetupFile => ({ mapId, mapName, kind: 'notes', path, content })
const skill = (mapId: string, path: string, content = 'skill'): SetupFile => ({ mapId, mapName: 'Codebase', kind: 'skills', path, content })

test('skills and instructions keep their place; notes go under notes/<map>/', () => {
  const placed = layoutSetup([skill('s', '.claude/skills/release/SKILL.md'), skill('s', 'CLAUDE.md'), note('n', 'iOS playbook', 'index.md')])
  assert.deepEqual(
    placed.map((file) => [file.path, file.listed]),
    [
      ['.claude/skills/release/SKILL.md', false],
      ['CLAUDE.md', false],
      ['notes/ios-playbook/index.md', true],
    ],
  )
})

test('two maps with one name get a folder each', () => {
  const placed = layoutSetup([note('a', 'Notes', 'x.md'), note('b', 'Notes', 'x.md'), note('c', '¡¡¡', 'y.md')])
  assert.deepEqual(
    placed.map((file) => file.path),
    ['notes/notes/x.md', 'notes/notes-2/x.md', 'notes/map/y.md'],
  )
})

test('a second CLAUDE.md goes with the notes instead of replacing the first', () => {
  const placed = layoutSetup([skill('s1', 'CLAUDE.md', 'one'), { ...skill('s2', 'CLAUDE.md', 'two'), mapName: 'Other app' }])
  assert.deepEqual(
    placed.map((file) => [file.path, file.content]),
    [
      ['CLAUDE.md', 'one'],
      ['notes/other-app/CLAUDE.md', 'two'],
    ],
  )
})

test('nothing is placed outside the folder', () => {
  assert.deepEqual(layoutSetup([note('n', 'N', '../escape.md'), note('n', 'N', '/etc/hosts'), note('n', 'N', 'a/../../b.md')]), [])
})

test('the notes are listed for the agent with their titles, by their place in its folder', () => {
  const placed = layoutSetup([
    skill('s', 'CLAUDE.md'),
    note('n', 'iOS playbook', 'release-checklist.md', '# Release checklist\n\n1. Green CI\n'),
    note('n', 'iOS playbook', 'diagram.png', 'binary'),
  ])
  const context = notesContext(placed, '/tmp/eval')
  assert.match(context, /^# Notes\n/)
  assert.match(context, /- \/tmp\/eval\/notes\/ios-playbook\/release-checklist\.md: Release checklist/)
  assert.doesNotMatch(context, /CLAUDE\.md|diagram\.png/)
})

test('no notes, no list', () => {
  assert.equal(notesContext(layoutSetup([skill('s', '.claude/skills/x/SKILL.md')]), '/tmp/eval'), '')
})

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { describeMatches, searchNotes } from './search'

const files = [
  { path: 'index.md', content: '# Home\n\nStart here. The release checklist is in [[release]].' },
  { path: 'release.md', content: '# Release\n\nSign the build, then upload it.\nTell the team when the release is out.' },
  { path: '.claude/skills/ship/SKILL.md', content: '---\nname: ship\ndescription: Use when releasing a build.\n---\nRun the release script.' },
  { path: 'design.md', content: '# Design\n\nTokens only.' },
]

test('a note named by the words ranks first, then notes that mention them', () => {
  const found = searchNotes(files, 'release')
  assert.equal(found[0].path, 'release.md')
  assert.deepEqual(
    found.map((m) => m.path),
    ['release.md', 'index.md', '.claude/skills/ship/SKILL.md'],
  )
  assert.equal(found.some((m) => m.path === 'design.md'), false)
})

test('a skill is found by its name and shows the lines that match', () => {
  const [first] = searchNotes(files, 'ship build')
  assert.equal(first.path, '.claude/skills/ship/SKILL.md')
  assert.equal(first.title, 'ship')
  assert.ok(first.lines.some((line) => line.includes('releasing a build')))
})

test('notes with every word rank above notes with some', () => {
  const found = searchNotes(files, 'sign upload release')
  assert.equal(found[0].path, 'release.md')
})

test('nothing to search for finds nothing, and the Delegate is told so', () => {
  assert.deepEqual(searchNotes(files, '  '), [])
  assert.equal(describeMatches([], 'paywall'), 'No note matches “paywall”.')
  assert.match(describeMatches([{ map: 'Notes', match: searchNotes(files, 'tokens')[0] }], 'tokens'), /^- Notes \/ design\.md \(“design”\)\n {4}Tokens only\./)
})

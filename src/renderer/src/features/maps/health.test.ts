import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { MapFile } from '@shared/types'
import { checkMapHealth, describeHealth } from './health'

const note = (path: string, content: string): MapFile => ({ path, content })
const skill = (name: string, description: string | undefined, body: string): MapFile =>
  note(`.claude/skills/${name}/SKILL.md`, `---\nname: ${name}\n${description ? `description: ${description}\n` : ''}---\n\n${body}`)

test('a link to a note that doesn’t exist is a gap, with every note that uses it', () => {
  const health = checkMapHealth([note('index.md', '# Home\n\nSee [[release]] and [[style]].'), note('style.md', 'Write plainly. Back to [[index]], then [[release]].')])
  assert.deepEqual(health.missing, [{ target: 'release', from: ['index.md', 'style.md'] }])
  // index ↔ style is one connection, however many times either links the other.
  assert.equal(health.links, 1)
})

test('a skill without a description is a gap: agents can’t tell when to use it', () => {
  const health = checkMapHealth([note('CLAUDE.md', '# Repo'), skill('ship', 'Use when releasing.', 'Steps.'), skill('lint', undefined, 'Run the linter.')], 'skills')
  assert.deepEqual(health.undescribed, ['.claude/skills/lint/SKILL.md'])
})

test('a note with only a heading is empty', () => {
  const health = checkMapHealth([note('index.md', '# Home\n\n[[todo]]'), note('todo.md', '# Todo\n\n')])
  assert.deepEqual(health.empty, ['todo.md'])
  assert.deepEqual(health.orphans, [], 'an empty note is reported once, as empty')
})

test('orphans: nothing links to them and they link nowhere; the entry note and CLAUDE.md are roots', () => {
  const health = checkMapHealth([note('index.md', '# Home\n\n[[a]]'), note('a.md', 'Alpha is linked from home.'), note('b.md', 'Beta stands alone in the map.')])
  assert.deepEqual(health.orphans, ['b.md'])
})

test('in a skills map, being in a CLAUDE.md’s folder doesn’t count as being linked', () => {
  const files = [note('CLAUDE.md', '# Repo\n\nUse the ship-it skill to release.'), skill('ship-it', 'Use when releasing.', 'Steps.'), skill('old-thing', 'Use for the old thing.', 'Steps.')]
  const health = checkMapHealth(files, 'skills')
  assert.deepEqual(health.orphans, ['.claude/skills/old-thing/SKILL.md'])
  // Named in CLAUDE.md without a link: where a [[link]] would join them.
  assert.deepEqual(health.unlinked, [{ path: '.claude/skills/ship-it/SKILL.md', title: 'ship-it', from: ['CLAUDE.md'] }])
})

test('two skills with the same name are duplicates', () => {
  const health = checkMapHealth([skill('deploy', 'Use to deploy.', 'A.'), note('apps/web/.claude/skills/deploy/SKILL.md', '---\nname: deploy\ndescription: Deploy the web app.\n---\nB.')], 'skills')
  assert.deepEqual(health.duplicates, [{ paths: ['.claude/skills/deploy/SKILL.md', 'apps/web/.claude/skills/deploy/SKILL.md'], why: 'both called “deploy”' }])
})

test('two notes with different names and nearly the same words are duplicates; different notes are not', () => {
  const text = 'Releases go out on Thursday after the changelog is written, the build is signed with the team certificate, notarized, uploaded to the releases repository and announced in the shipping channel.'
  const health = checkMapHealth([
    note('release.md', `# Release\n\n${text}`),
    note('shipping.md', `# Shipping\n\n${text} Ask Dana first.`),
    note('design.md', '# Design\n\nColours come from tokens; components only use the design system, never raw values, and spacing follows the eight point grid everywhere in the app.'),
  ])
  assert.equal(health.duplicates.length, 1)
  assert.deepEqual(health.duplicates[0].paths, ['release.md', 'shipping.md'])
  assert.match(health.duplicates[0].why, /\d+% of their words are the same/)
})

test('a note named in another’s text without a link is an unlinked mention; a linked one is not', () => {
  const health = checkMapHealth([
    note('index.md', '# Home\n\nThe release checklist matters. So does [[Design tokens]].'),
    note('Release checklist.md', 'Steps to ship, see [[index]].'),
    note('Design tokens.md', 'Colours, see [[index]]. Also the release checklist.'),
  ])
  assert.deepEqual(health.unlinked, [{ path: 'Release checklist.md', title: 'Release checklist', from: ['Design tokens.md', 'index.md'] }])
})

test('the Delegate reads the check as short grouped lines, and a quiet line when all is well', () => {
  const healthy = checkMapHealth([note('index.md', '# Home\n\n[[a]]'), note('a.md', 'Alpha, back to [[index]].')])
  assert.equal(describeHealth('Notes', healthy), 'Notes: 2 notes, 1 link.\nNo gaps, orphans or duplicates stand out.')
  const messy = describeHealth('Notes', checkMapHealth([note('index.md', '# Home\n\n[[missing]]'), note('lonely.md', 'Nobody links here.')]))
  assert.match(messy, /Gaps:\n- \[\[missing\]\] doesn't exist yet; linked from index\.md/)
  assert.match(messy, /Orphans .*:\n- lonely\.md/)
})

test('skills that break the writing guidance are flagged, with what to change', () => {
  const good = skill('release', 'Walks through shipping a build to the App Store. Use when the user asks to release, ship or submit a build.', 'Steps.')
  const vague = skill('notes', 'Helps with notes and other documentation things.', 'Steps.')
  const firstPerson = skill('triage', 'I can sort incoming bugs by severity. Use when new issues arrive.', 'Steps.')
  const misnamed = note('.claude/skills/deploy/SKILL.md', '---\nname: Deploy_Prod\ndescription: Deploys to production servers. Use when the user says deploy or ship to prod.\n---\n\nSteps.')
  const shouty = skill('style', 'Formats Swift code the house way. Use before committing Swift changes.', 'You MUST do this. NEVER that. ALWAYS this. IMPORTANT: and that.')
  const long = note('CLAUDE.md', Array.from({ length: 230 }, (_, i) => `Line ${i}`).join('\n'))
  const health = checkMapHealth([long, good, vague, firstPerson, misnamed, shouty], 'skills')
  assert.deepEqual(
    health.lint.map((l) => l.path),
    ['CLAUDE.md', '.claude/skills/notes/SKILL.md', '.claude/skills/triage/SKILL.md', '.claude/skills/deploy/SKILL.md', '.claude/skills/style/SKILL.md'],
  )
  assert.match(health.lint[0].problems[0], /230 lines and loads into every session/)
  assert.deepEqual(health.lint[1].problems, ['its description says what it does but not when to use it'])
  assert.match(health.lint[2].problems[0], /third person/)
  assert.match(health.lint[3].problems[0], /lowercase letters, digits and hyphens/)
  assert.match(health.lint[4].problems[0], /shouts 4 rules/)
  assert.match(describeHealth('Skills', health), /Against the skill guidance .*:\n- CLAUDE\.md: it's 230 lines/)
})

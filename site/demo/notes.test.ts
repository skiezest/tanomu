import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BRANCH, ENTRY, NOTES, checkReply, graphOf, linksOf, listed, mentionsOf, withBranch } from './notes'

test('every link in the demo map points at a note in it', () => {
  for (const [name, body] of Object.entries(NOTES)) for (const target of linksOf(body)) assert.ok(target in NOTES, `${name} links to ${target}`)
})

test('nothing in the map is an orphan, so the check finds only topics missing', () => {
  const { links } = graphOf(NOTES)
  for (const name of Object.keys(NOTES)) assert.ok(links.some((l) => l.source === name || l.target === name), `${name} is on its own`)
})

test('each note of the branch links back to notes the map already has', () => {
  for (const note of BRANCH) {
    const targets = linksOf(note.body)
    assert.ok(targets.length > 0, `${note.name} links nowhere`)
    for (const target of targets) assert.ok(target in NOTES, `${note.name} links to ${target}`)
  }
})

test('the branch joins the map note by note, and the index links them all once it is edited', () => {
  assert.deepEqual(withBranch(0, false), NOTES)
  assert.equal(Object.keys(withBranch(2, false)).length, Object.keys(NOTES).length + 2)
  assert.equal(withBranch(3, false)[ENTRY], NOTES[ENTRY])
  const linked = withBranch(3, true)
  assert.deepEqual(linksOf(linked[ENTRY]).slice(-3), BRANCH.map((note) => note.name))
  assert.deepEqual(
    mentionsOf(linked, 'accessibility').map((m) => m.note),
    [ENTRY],
  )
})

test('what the Delegate says counts the map as the graph draws it', () => {
  const { nodes, links } = graphOf(NOTES)
  assert.match(checkReply('iOS playbook'), new RegExp(`^iOS playbook: ${nodes.length} notes, ${links.length} links`))
  assert.match(checkReply('iOS playbook'), /accessibility, localization or App Store review/)
  assert.equal(listed(['a']), 'a')
  assert.equal(listed(['a', 'b'], 'and'), 'a and b')
})

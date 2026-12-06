import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PICKED_HOLD_MS, ghostsExpireAt, pendingGhosts, proposalSnippet } from './proposals'
import { snippetAnswerText } from './snippets'
import type { DelegateMessage } from './types'

const NOTES = [
  { path: 'accessibility.md', title: 'Accessibility', about: 'VoiceOver, Dynamic Type' },
  { path: 'localization.md', title: 'Localization' },
]

function proposed(answer?: { action: number; picks: number[]; at: number }): DelegateMessage {
  const snippet = proposalSnippet('iOS playbook', NOTES, { fromTitle: 'index' })
  return {
    id: 'm1',
    author: 'delegate',
    text: 'Two notes would cover it.',
    createdAt: '2026-12-06T10:00:00.000Z',
    snippet: answer ? { ...snippet, answer: { action: answer.action, picks: { 0: answer.picks }, at: new Date(answer.at).toISOString() } } : snippet,
    proposal: { mapId: 'map', from: 'index.md', notes: NOTES.map(({ path, title }) => ({ path, title })) },
  } as DelegateMessage
}

const none = () => false

test('asks with every note ticked, Add branch and Not now, and the answer names the paths', () => {
  const snippet = proposalSnippet('iOS playbook', NOTES, { fromTitle: 'index' })
  assert.equal(snippet.title, 'A branch for iOS playbook')
  assert.deepEqual(snippet.blocks[0], {
    type: 'checklist',
    title: 'New notes, linked from index',
    items: [
      { id: 'accessibility.md', label: 'Accessibility', detail: 'VoiceOver, Dynamic Type' },
      { id: 'localization.md', label: 'Localization' },
    ],
    checked: [0, 1],
  })
  assert.deepEqual(snippet.actions.map((a) => a.label), ['Add branch', 'Not now'])
  assert.match(snippetAnswerText(snippet, { action: 0, picks: { 0: [1] } }), /^\*\*Add branch\*\*.*\n.*Localization \(`localization.md`\)/)
})

test('an unanswered proposal shows all its notes as ghosts, except notes that exist', () => {
  assert.deepEqual(pendingGhosts([proposed()], 'map', none, 0), { from: 'index.md', notes: [{ path: 'accessibility.md', title: 'Accessibility' }, { path: 'localization.md', title: 'Localization' }] })
  assert.deepEqual(pendingGhosts([proposed()], 'map', (path) => path === 'accessibility.md', 0)?.notes.map((n) => n.path), ['localization.md'])
  assert.equal(pendingGhosts([proposed()], 'other map', none, 0), undefined)
})

test('after Add branch only the picked notes stay, and only for a while', () => {
  const at = Date.parse('2026-12-06T10:01:00.000Z')
  const accepted = proposed({ action: 0, picks: [1], at })
  assert.deepEqual(pendingGhosts([accepted], 'map', none, at + 1000)?.notes.map((n) => n.path), ['localization.md'])
  assert.equal(pendingGhosts([accepted], 'map', none, at + PICKED_HOLD_MS + 1), undefined)
  assert.equal(ghostsExpireAt([accepted], 'map'), at + PICKED_HOLD_MS)
})

test('Not now, or a newer proposal, puts the old ghosts away', () => {
  assert.equal(pendingGhosts([proposed({ action: 1, picks: [0, 1], at: 0 })], 'map', none, 1), undefined)
  const newer = { ...proposed(), id: 'm2', proposal: { mapId: 'map', notes: [{ path: 'glossary.md', title: 'Glossary' }] } }
  assert.deepEqual(pendingGhosts([proposed(), newer], 'map', none, 0), { from: undefined, notes: [{ path: 'glossary.md', title: 'Glossary' }] })
})

test('a note written and then undone doesn’t come back as a ghost', () => {
  const at = Date.parse('2026-12-06T10:01:00.000Z')
  const written = {
    id: 'm3',
    author: 'delegate',
    text: 'Added Localization.',
    createdAt: '2026-12-06T10:01:05.000Z',
    changes: [{ id: 'c1', summary: 'Added iOS playbook/localization.md', state: 'undone', open: { mapId: 'map', path: 'localization.md' } }],
  } as DelegateMessage
  assert.equal(pendingGhosts([proposed({ action: 0, picks: [1], at }), written], 'map', none, at + 1000), undefined)
})

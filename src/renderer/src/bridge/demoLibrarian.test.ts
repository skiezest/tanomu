import assert from 'node:assert/strict'
import { test } from 'node:test'
import { snippetAnswerText } from '@shared/snippets'
import { branchSnippet, keywords, linkLine, noteFor, readLibrarianIntent, searchHits } from './demoLibrarian'

test('reads the empty state’s examples as the tools they need', () => {
  assert.deepEqual(readLibrarianIntent('What’s missing from our skills?'), { kind: 'check' })
  assert.deepEqual(readLibrarianIntent('Find notes that say the same thing'), { kind: 'check' })
  assert.deepEqual(readLibrarianIntent('Write a skill for how we release'), { kind: 'write', topic: 'how we release' })
})

test('reads searches down to their keywords', () => {
  assert.deepEqual(readLibrarianIntent('Find notes about networking'), { kind: 'search', query: 'networking' })
  assert.deepEqual(readLibrarianIntent('Where do we explain retries?'), { kind: 'search', query: 'retries' })
  assert.equal(keywords('the notes about our snapshot tests'), 'snapshot tests')
})

test('reads branches, opening a note, and anything else', () => {
  assert.deepEqual(readLibrarianIntent('Propose a new branch'), { kind: 'branch' })
  assert.deepEqual(readLibrarianIntent('Open the release checklist'), { kind: 'read', note: 'release checklist' })
  assert.deepEqual(readLibrarianIntent('Switch to light mode'), { kind: 'other' })
})

test('the branch proposal’s answer comes back as the notes to write', () => {
  const snippet = branchSnippet('iOS playbook')
  const answer = snippetAnswerText(snippet, { action: 0, picks: { 0: [0, 2] } })
  assert.deepEqual(readLibrarianIntent(answer), { kind: 'add-branch', paths: ['accessibility.md', 'app-store-review.md'] })
  assert.deepEqual(readLibrarianIntent(snippetAnswerText(snippet, { action: 1, picks: { 0: [0] } })), { kind: 'not-now' })
})

test('names a note and its file from the topic', () => {
  assert.deepEqual(noteFor('how we release'), { title: 'How we release', path: 'how-we-release.md' })
  assert.deepEqual(noteFor('“API errors”'), { title: 'API errors', path: 'api-errors.md' })
})

test('adds links after the index’s last list item, or not at all when that line repeats', () => {
  const index = '# iOS playbook\n\n- Testing: [[snapshot-tests]]\n- Shipping: [[release-checklist]]\n'
  assert.deepEqual(linkLine(index, ['how-we-release']), { oldText: '- Shipping: [[release-checklist]]', newText: '- Shipping: [[release-checklist]]\n- [[how-we-release]]' })
  assert.deepEqual(linkLine('# Notes\n\nStart here.\n', ['a', 'b']), { oldText: 'Start here.', newText: 'Start here.\n- [[a]]\n- [[b]]' })
  assert.equal(linkLine('- same\n- same\n', ['a']), undefined)
})

test('shortens search results to a title and the first matching line, as prose', () => {
  const result = [
    '- iOS playbook / networking.md (“networking”)',
    '    Errors are typed. Retries live in one place.',
    '- iOS playbook / swiftui-style.md (“swiftui-style”)',
    '    - Previews for every state, checked by [[snapshot-tests]].',
    '- iOS playbook / snapshot-tests.md (“snapshot-tests”)',
    '    # Snapshot tests',
    '- iOS playbook / index.md (“index”)',
  ].join('\n')
  assert.deepEqual(searchHits(result), [
    '- **networking**: Errors are typed. Retries live in one place.',
    '- **swiftui-style**: Previews for every state, checked by snapshot-tests.',
    '- **snapshot-tests**',
    '- **index**',
  ])
})

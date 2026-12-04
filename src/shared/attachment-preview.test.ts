import assert from 'node:assert/strict'
import { test } from 'node:test'
import { attachmentType, fileBadge, linearCategory, linearPreview, pdfPageCount, previewOf, slackPreview, textPreview } from './attachment-preview'

const file = (name: string, mime = 'application/octet-stream') => ({ name, mime, kind: 'file' })

const SLACK_THREAD = `# Slack thread in #ios-team

Link: https://acme.slack.com/archives/C024BE91L/p1731400000123456
Workspace: Acme
3 messages

**Dana Kim** · 2026-11-12 09:14 UTC

The paywall crashes when you background the app *mid-purchase*. See [the trace](https://example.com/t).

**Sam** · 2026-11-12 09:20 UTC

On it.

**Dana Kim** · 2026-11-12 09:31 UTC

Thanks!
`

const SLACK_MESSAGE = `# Slack message in #core

Link: https://acme.slack.com/archives/C1/p1731400000123456
The linked message is marked ★; the ones before it are for context.

**Sam** · 2026-11-12 09:00 UTC

Morning

**Linear** · 2026-11-12 09:05 UTC ★

Created issue IOS-412
`

const LINEAR = `# IOS-412 Paywall crashes when backgrounded

Linear issue: https://linear.app/acme/issue/IOS-412/paywall

- Status: In Progress
- Priority: High
- Assignee: Dana Kim
- Project: Paywall
- Created: 2026-11-10 08:00 by Sam

## Description

Steps:
- Status: not a fact

## Comments (2)

**Sam** · 2026-11-11 10:00

Repro'd.
`

test('sorts attachments into the card they get', () => {
  assert.equal(attachmentType({ name: 'shot.png', mime: 'image/png', kind: 'image' }), 'image')
  assert.equal(attachmentType(file('demo.mov')), 'video')
  assert.equal(attachmentType(file('spec.pdf')), 'pdf')
  assert.equal(attachmentType(file('Slack core · Linear Created issue.md', 'text/markdown')), 'slack')
  assert.equal(attachmentType(file('IOS-412 Paywall crashes.md', 'text/markdown')), 'linear')
  assert.equal(attachmentType(file('notes.md')), 'markdown')
  assert.equal(attachmentType(file('Paywall.swift')), 'code')
  assert.equal(attachmentType(file('events.csv')), 'data')
  assert.equal(attachmentType(file('crash.log')), 'text')
  assert.equal(attachmentType(file('archive.zip')), 'file')
  assert.equal(fileBadge('Paywall.swift'), 'SWIFT')
  assert.equal(fileBadge('Makefile'), 'FILE')
})

test('reads a Slack thread: who started it, where, and how long it is', () => {
  const preview = slackPreview(SLACK_THREAD)
  assert.deepEqual(preview, {
    type: 'slack',
    where: '#ios-team',
    author: 'Dana Kim',
    text: 'The paywall crashes when you background the app mid-purchase. See the trace.',
    at: '2026-11-12T09:14:00Z',
    messages: 3,
    url: 'https://acme.slack.com/archives/C024BE91L/p1731400000123456',
  })
})

test('a lone Slack message shows the linked one, not the context before it', () => {
  const preview = slackPreview(SLACK_MESSAGE)
  assert.equal(preview?.author, 'Linear')
  assert.equal(preview?.text, 'Created issue IOS-412')
  assert.equal(preview?.messages, undefined)
})

test('Slack and Linear files say what they are from the name until the text loads', () => {
  assert.deepEqual(previewOf(file('Slack core · Linear Created issue IOS-412.md', 'text/markdown')), {
    type: 'slack',
    where: '#core',
    author: '',
    text: 'Linear Created issue IOS-412',
  })
  assert.deepEqual(previewOf(file('Slack a direct message · Dana hi.md', 'text/markdown')), { type: 'slack', where: 'a direct message', author: '', text: 'Dana hi' })
  assert.deepEqual(previewOf(file('IOS-412 Paywall crashes.md', 'text/markdown')), { type: 'linear', identifier: 'IOS-412', title: 'Paywall crashes', category: 'todo' })
  assert.equal(previewOf(file('notes.md')), undefined)
})

test('reads a Linear issue: id, title, status and who has it', () => {
  assert.deepEqual(linearPreview(LINEAR), {
    type: 'linear',
    identifier: 'IOS-412',
    title: 'Paywall crashes when backgrounded',
    status: 'In Progress',
    category: 'active',
    priority: 'High',
    assignee: 'Dana Kim',
    project: 'Paywall',
    comments: 2,
    url: 'https://linear.app/acme/issue/IOS-412/paywall',
  })
  // A renamed file is still recognised by what's in it.
  assert.equal(previewOf(file('issue.md'), LINEAR)?.type, 'linear')
  assert.equal(previewOf(file('thread.md'), SLACK_THREAD)?.type, 'slack')
})

test('guesses a status glyph from a Linear status name', () => {
  assert.equal(linearCategory('Backlog'), 'backlog')
  assert.equal(linearCategory('Todo'), 'todo')
  assert.equal(linearCategory('In Progress'), 'active')
  assert.equal(linearCategory('In Review'), 'review')
  assert.equal(linearCategory('Done'), 'done')
  assert.equal(linearCategory('Canceled'), 'canceled')
  assert.equal(linearCategory(undefined), 'todo')
})

test('a document shows its heading and first words; code keeps its lines', () => {
  assert.deepEqual(textPreview('# Launch plan\n\nShip the **paywall** fix first.\n\n## Later\n\n- Tidy up\n', 'markdown'), {
    type: 'markdown',
    title: 'Launch plan',
    snippet: 'Ship the paywall fix first. Tidy up',
    lines: 7,
  })
  assert.deepEqual(textPreview('\nimport Foo\n\n\tfunc run() {}\n', 'code'), { type: 'code', snippet: 'import Foo\n  func run() {}', lines: 4 })
})

test('counts PDF pages from the page tree', () => {
  const bytes = (text: string) => new TextEncoder().encode(text)
  assert.equal(pdfPageCount(bytes('%PDF-1.4\n2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 12 >>\nendobj')), 12)
  assert.equal(pdfPageCount(bytes('<< /Count 3 /Kids [] /Type /Pages >> << /Type /Pages /Count 7 >>')), 7)
  assert.equal(pdfPageCount(bytes('%PDF-1.7 compressed')), undefined)
})

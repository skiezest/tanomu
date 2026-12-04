import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { ChangedFile } from '@shared/review'
import type { ThreadEntry } from '@shared/types'
import { evidenceOf } from './evidence'
import { highlightLine, languageOf } from './highlight'
import { riskFlags } from './risks'

const file = (path: string, additions = 5, deletions = 1, extra: Partial<ChangedFile> = {}): ChangedFile => ({
  path,
  status: 'modified',
  additions,
  deletions,
  binary: false,
  large: false,
  generated: false,
  signature: path,
  ...extra,
})

const ids = (files: ChangedFile[], others = [] as { key: string; paths: string[] }[]) => riskFlags(files, others).map((f) => f.id)

test('flags source changes without tests, and not when tests changed', () => {
  assert.deepEqual(ids([file('src/app.ts')]), ['no-tests'])
  assert.deepEqual(ids([file('src/app.ts'), file('src/app.test.ts')]), [])
  assert.deepEqual(ids([file('Sources/Feed/FeedView.swift'), file('Tests/FeedTests/FeedViewTests.swift')]), [])
  assert.deepEqual(ids([file('README.md')]), [], 'docs alone need no tests')
})

test('flags payment, auth, migrations, dependencies and CI by path', () => {
  assert.deepEqual(ids([file('Sources/Paywall/PaywallView.swift'), file('Tests/PaywallTests.swift')]), ['payments'])
  assert.deepEqual(ids([file('app/services/stripe_checkout.rb'), file('spec/checkout_spec.rb')]), ['payments'])
  assert.deepEqual(ids([file('src/display.ts'), file('src/display.test.ts')]), [], '"display" is not payment code')
  assert.deepEqual(ids([file('src/ds/tokens.css')]), [], 'design tokens are not secrets')
  assert.deepEqual(ids([file('src/auth/session.ts'), file('src/auth/session.test.ts')]), ['security'])
  assert.deepEqual(ids([file('db/migrations/2026_add_plan.sql')]), ['migrations'])
  assert.deepEqual(ids([file('package.json'), file('package-lock.json', 900, 300, { generated: true })]), ['dependencies'])
  assert.deepEqual(ids([file('.github/workflows/ci.yml')]), ['ci'])
})

test('flags large changes, generated files aside, and overlap with other tasks', () => {
  assert.deepEqual(ids([file('docs/a.md', 700, 200)]), ['large'])
  assert.deepEqual(ids([file('yarn.lock', 5000, 4000, { generated: true })]), ['dependencies'])
  const flags = riskFlags([file('docs/a.md'), file('docs/new.md', 1, 0, { oldPath: 'docs/old.md', status: 'renamed' })], [
    { key: 'SCP-14', paths: ['docs/old.md', 'docs/other.md'] },
    { key: 'SCP-15', paths: ['elsewhere.md'] },
  ])
  assert.deepEqual(
    flags.map((f) => [f.id, f.label]),
    [['conflict:SCP-14', 'Overlaps SCP-14']],
  )
  assert.match(flags[0].detail!, /docs\/old\.md/)
})

test('reads summary, screenshots and the last test run from the thread', () => {
  const lead = { id: 'lead', name: 'Tanomu' }
  const shot = { id: 'a', name: 's.png', mime: 'image/png', size: 1, url: 'data:', kind: 'screenshot' as const, createdAt: '' }
  const thread: ThreadEntry[] = [
    { kind: 'tool', id: '1', createdAt: '', agent: lead, tool: 'Bash', summary: 'Ran 12 tests', state: 'error' },
    { kind: 'screenshot', id: '2', createdAt: '', agent: lead, attachment: shot, caption: 'After', source: 'simulator' },
    { kind: 'subagent', id: '3', createdAt: '', agent: { id: 't', name: 'Tests', parentId: 'lead' }, task: 'Run snapshot tests', state: 'done', result: '42 passed' },
    { kind: 'message', id: '4', createdAt: '', author: 'agent', agent: lead, text: '## Done\n\n- Moved the **price** below the title\n- Added `tests`\nC1: Fixed.' },
  ]
  const evidence = evidenceOf({ thread })
  // Headings are structure, not summary: the lead starts at what was done.
  assert.equal(evidence.summary, 'Moved the price below the title Added tests')
  assert.deepEqual(evidence.screenshots.map((s) => s.caption), ['After'])
  assert.deepEqual(evidence.tests, { state: 'passed', summary: '42 passed' })
  assert.equal(evidenceOf({ thread: [] }).tests, undefined)
})

test('highlights by token kind, carrying block comments across lines', () => {
  assert.equal(languageOf('a/View.swift'), 'c')
  assert.equal(languageOf('Podfile'), 'hash')
  assert.equal(languageOf('README.md'), 'plain')
  const kinds = (text: string, state = {}) => highlightLine(text, 'c', state).filter((t) => t.text.trim()).map((t) => `${t.kind}:${t.text.trim()}`)
  assert.deepEqual(kinds('let price = "4.99" // USD'), ['keyword:let', 'plain:price =', 'string:"4.99"', 'comment:// USD'])
  assert.deepEqual(kinds('Text(42)'), ['type:Text', 'plain:(', 'number:42', 'plain:)'])
  assert.deepEqual(kinds('fetch("https://x.dev")'), ['call:fetch', 'plain:(', 'string:"https://x.dev"', 'plain:)'])
  const state = {}
  assert.deepEqual(kinds('x /* start', state), ['plain:x', 'comment:/* start'])
  assert.deepEqual(kinds('end */ return', state), ['comment:end */', 'keyword:return'])
})

test('answers to review questions are not the report', () => {
  const lead = { id: 'lead', name: 'Tanomu' }
  const thread: ThreadEntry[] = [
    { kind: 'message', id: '1', createdAt: '', author: 'agent', agent: lead, text: 'Built the paywall variants.' },
    { kind: 'message', id: '2', createdAt: '', author: 'user', text: 'Why an enum?', inReview: true },
    { kind: 'message', id: '3', createdAt: '', author: 'agent', agent: lead, text: 'Because the variants are fixed.' },
  ]
  assert.equal(evidenceOf({ thread }).summary, 'Built the paywall variants.')
  // A later ordinary message (send back) makes the next reply a report again.
  thread.push({ kind: 'message', id: '4', createdAt: '', author: 'user', text: 'Rename it.' }, { kind: 'message', id: '5', createdAt: '', author: 'agent', agent: lead, text: 'Renamed.' })
  assert.equal(evidenceOf({ thread }).summary, 'Renamed.')
})

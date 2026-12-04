import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { AgentState, Task, ThreadEntry } from '@shared/types'
import { describeResults, phaseOf, reviewResults } from './progress'

const at = '2026-11-10T12:00:00.000Z'
const lead = { id: 'lead', name: 'Tanomu' }
let n = 0
const tool = (name: string, summary: string, state: 'running' | 'done' | 'error' = 'done', detail?: string): ThreadEntry => ({
  kind: 'tool',
  id: `e${n++}`,
  createdAt: at,
  agent: lead,
  tool: name,
  summary,
  detail,
  state,
})
const said = (author: 'user' | 'agent', text: string): ThreadEntry => ({ kind: 'message', id: `e${n++}`, createdAt: at, author, text })
const shot: ThreadEntry = {
  kind: 'screenshot',
  id: 'shot',
  createdAt: at,
  source: 'simulator',
  attachment: { id: 'a', name: 's.png', mime: 'image/png', size: 1, url: 'data:', kind: 'screenshot', createdAt: at },
}
const task = (thread: ThreadEntry[], agent: Partial<AgentState> = {}) => ({ thread, agent: { state: 'running', ...agent } }) as Pick<Task, 'agent' | 'thread'>

test('a fresh run is planning', () => {
  assert.equal(phaseOf(task([tool('Grep', 'Searched for “Settings”'), tool('Read', 'Read App.swift')])), 'plan')
})

test('changing files or starting subagents is building', () => {
  assert.equal(phaseOf(task([tool('Read', 'Read App.swift'), tool('Edit', 'Edited App.swift')])), 'build')
  assert.equal(phaseOf(task([{ kind: 'subagent', id: 's', createdAt: at, agent: { id: 'sub', name: 'UI', parentId: 'lead' }, task: 'UI', state: 'running' }])), 'build')
})

test('checking after a change is verifying; checking before one is still planning', () => {
  assert.equal(phaseOf(task([tool('Bash', 'Ran npm test'), tool('Read', 'Read a.ts')])), 'plan')
  assert.equal(phaseOf(task([tool('Edit', 'Edited a.ts'), tool('Bash', 'Ran xcodebuild test')])), 'verify')
  assert.equal(phaseOf(task([tool('Write', 'Wrote a.ts'), shot])), 'verify')
})

test('phases only move forward within a run', () => {
  assert.equal(phaseOf(task([tool('Edit', 'Edited a.ts'), tool('Bash', 'Ran npm test'), tool('Edit', 'Edited b.ts')])), 'verify')
})

test('a reply from the user starts over at planning', () => {
  assert.equal(phaseOf(task([tool('Edit', 'Edited a.ts'), shot, said('user', 'Make it smaller'), tool('Read', 'Read a.ts')])), 'plan')
})

test('the phase the agent reported wins', () => {
  assert.equal(phaseOf(task([tool('Read', 'Read a.ts')], { phase: 'verify' })), 'verify')
})

const results = (thread: ThreadEntry[], more: Partial<Pick<Task, 'reads' | 'review' | 'pr' | 'description'>> = {}, options?: { pr?: boolean }) =>
  reviewResults({ thread, description: '', ...more }, options)
const kinds = (items: ReturnType<typeof reviewResults>) => items.map((item) => `${item.kind}${item.badge ? ` ${item.badge}` : ''}${item.failed ? ' failed' : ''}`)
const file = (name: string, mime: string) => ({ id: name, name, mime, size: 1, url: 'data:', kind: 'file' as const, createdAt: at })

test('the ready card counts changed files, screenshots and the last test run', () => {
  const thread = [
    tool('Edit', 'Edited a.ts', 'done', '/r/a.ts'),
    tool('Edit', 'Edited a.ts', 'done', '/r/a.ts'),
    tool('Write', 'Wrote b.ts', 'done', '/r/b.ts'),
    shot,
    tool('Bash', 'Ran npm test', 'error'),
    tool('Bash', 'Ran npm test', 'done'),
  ]
  const items = results(thread)
  assert.deepEqual(kinds(items), ['changes 2', 'screenshots', 'tests'])
  assert.equal(describeResults(items), '2 files changed · 1 screenshot · tests pass')
  assert.deepEqual(kinds(results([tool('Bash', 'Ran xcodebuild test', 'error')])), ['tests failed'])
})

test('test targets named in CamelCase are test runs, and a count of failures fails them', () => {
  assert.deepEqual(kinds(results([tool('Bash', 'Ran TimerTests: 20 passed')])), ['tests'])
  assert.deepEqual(kinds(results([tool('Bash', 'Ran WidgetSnapshotTests: 2 failed')])), ['tests failed'])
  assert.deepEqual(kinds(results([tool('Bash', 'Fetched the latest build')])), [])
})

test('editing or reading a test file is not a test run', () => {
  assert.deepEqual(kinds(results([tool('Edit', 'Edited progress.test.ts', 'done', '/r/progress.test.ts'), tool('Read', 'Read a.test.ts')])), ['changes'])
  assert.deepEqual(kinds(results([tool('Bash', 'Running npm test', 'running')])), [])
})

test('what the agent attached is told apart: images, recordings and files, with review materials', () => {
  const attached: ThreadEntry = { kind: 'message', id: 'm', createdAt: at, author: 'agent', text: 'Result', attachments: [file('flow.mov', 'video/quicktime'), file('a.png', 'image/png'), file('report.pdf', 'application/pdf')] }
  const yours: ThreadEntry = { kind: 'message', id: 'u', createdAt: at, author: 'user', text: 'See this', attachments: [file('mine.pdf', 'application/pdf')] }
  const review = {
    comments: [],
    counter: 0,
    materials: [
      { id: 'd1', title: 'Base', kind: 'diff' as const, base: 'main', head: 'a', createdAt: at },
      { id: 'd2', title: 'Top', kind: 'diff' as const, base: 'a', head: 'b', createdAt: at },
      { id: 'f', title: 'Notes', kind: 'file' as const, attachment: file('notes.md', 'text/markdown'), createdAt: at },
      { id: 'l', title: 'Doc', kind: 'link' as const, url: 'https://example.com/doc', createdAt: at },
    ],
  }
  assert.deepEqual(kinds(results([yours, shot, attached], { review })), ['diffs 2', 'screenshots 2', 'recordings', 'files 2', 'links'])
})

test('the pull request shows by number unless the card shows it already, and is not counted as a link', () => {
  const report = said('agent', 'Opened https://github.com/acme/app/pull/212 and wrote https://example.com/notes')
  assert.deepEqual(kinds(results([report])), ['links', 'pr #212'])
  assert.deepEqual(kinds(results([report], {}, { pr: false })), ['links'])
  assert.equal(describeResults(results([report])), '1 link · pull request #212')
})

test('note updates waiting count; notes read only join other results', () => {
  const proposal: ThreadEntry = { kind: 'proposal', id: 'p', createdAt: at, mapId: 'm', mapName: 'Map', path: 'a.md', before: '', after: 'x', reason: 'r', state: 'pending' }
  const kept: ThreadEntry = { ...proposal, id: 'k', state: 'accepted' }
  const note = (path: string) => ({ path: `/n/${path}`, note: { mapId: 'm', path }, at: '' })
  const reads = [note('a.md'), note('b.md'), note('a.md'), { path: '/x.ts', at: '' }]
  assert.deepEqual(kinds(results([proposal, kept], { reads })), ['proposals', 'reads 2'])
  assert.deepEqual(kinds(results([], { reads })), [])
  assert.deepEqual(results([said('agent', 'Ready. Release notes drafted.')]), [])
})

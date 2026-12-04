import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { ChangedFile } from '@shared/review'
import { parseBrief } from '@shared/review-brief'
import type { Status } from '@shared/types'
import { fallbackBrief, lead, verdictConsequences } from './brief'

const file = (path: string, extra: Partial<ChangedFile> = {}): ChangedFile => ({
  path,
  status: 'modified',
  additions: 4,
  deletions: 2,
  binary: false,
  large: false,
  generated: false,
  signature: 's',
  ...extra,
})

const statuses: Status[] = [
  { id: 'inbox', name: 'Inbox', category: 'backlog', color: 'gray' },
  { id: 'work', name: 'Working', category: 'active', color: 'amber' },
  { id: 'qa', name: 'QA', category: 'active', color: 'amber', instructions: 'Run the UI tests' },
  { id: 'review', name: 'Review', category: 'review', color: 'violet' },
  { id: 'done', name: 'Shipped', category: 'done', color: 'green' },
] as Status[]

test('a brief with an unknown block is refused with the block named', () => {
  const parsed = parseBrief({ headline: 'H', summary: 'S', blocks: [{ type: 'text', markdown: 'ok' }, { type: 'html', html: '<b>' }] })
  assert.equal(parsed.ok, false)
  assert.match(!parsed.ok ? parsed.problem : '', /blocks\[1\].*"html"/)
})

test('a risk without a valid level is refused; a valid brief keeps only known fields', () => {
  assert.equal(parseBrief({ headline: 'H', summary: 'S', blocks: [{ type: 'risks', items: [{ title: 'x', level: 'severe' }] }] }).ok, false)
  const parsed = parseBrief({
    headline: ' Paywall copy ',
    summary: 'Adds variants.',
    blocks: [{ type: 'risks', items: [{ title: 'Price string', level: 'high', path: 'a.swift', line: 12, onclick: 'x' }] }],
  })
  assert.ok(parsed.ok)
  assert.deepEqual(parsed.value, { headline: 'Paywall copy', summary: 'Adds variants.', blocks: [{ type: 'risks', items: [{ path: 'a.swift', line: 12, title: 'Price string', level: 'high' }] }] })
})

test('table rows are cut to the columns and bars need numbers', () => {
  const parsed = parseBrief({ headline: 'H', summary: 'S', blocks: [{ type: 'table', columns: ['A', 'B'], rows: [['1', '2', '3'], ['4']] }] })
  assert.ok(parsed.ok)
  assert.deepEqual(parsed.value.blocks[0], { type: 'table', columns: ['A', 'B'], rows: [['1', '2'], ['4', '']] })
  assert.equal(parseBrief({ headline: 'H', summary: 'S', blocks: [{ type: 'bars', items: [{ label: 'x', value: '3' }] }] }).ok, false)
})

test('the fallback brief starts with the biggest hand-written file and ranks where the change is', () => {
  const brief = fallbackBrief({
    task: { title: 'Paywall' },
    changes: { base: 'main', mergeBase: 'abc', branch: 'b', at: 0, files: [file('a/Small.swift'), file('a/Big.swift', { additions: 80 }), file('package-lock.json', { generated: true, additions: 900 })] },
    evidence: { summary: '', screenshots: [], outputs: [], links: [] },
    flags: [{ id: 'payments', label: 'Touches payment code', tone: 'warn', detail: 'a/Big.swift' }],
    openComments: 0,
  })
  assert.equal(brief.by, 'scop')
  const risks = brief.blocks.find((b) => b.type === 'risks')
  assert.deepEqual(risks?.type === 'risks' && risks.items[0], { title: 'Touches payment code', level: 'high', detail: 'a/Big.swift', path: 'a/Big.swift' })
  const checklist = brief.blocks.find((b) => b.type === 'checklist')
  assert.equal(checklist?.type === 'checklist' && checklist.items[0].path, 'a/Big.swift')
  const bars = brief.blocks.find((b) => b.type === 'bars')
  assert.deepEqual(bars?.type === 'bars' && bars.items.map((i) => i.label), ['Big.swift', 'Small.swift'])
})

test('a project that only moves the card says nothing merges; sending comments keeps the card in Review', () => {
  const result = verdictConsequences({
    task: { statusId: 'review', thread: [], workspace: { worktree: { path: '/w', branch: 'scop/scp-6', base: 'main' } } },
    project: { statuses, repoPath: '/r', onApprove: { action: 'done' } },
    pending: [{ id: 'c1' }, { id: 'c2' }],
  })
  assert.equal(result.approve[0], 'Accepts the result and moves the card to Shipped.')
  assert.match(result.approve[1], /scop\/scp-6.*nothing is merged into main/)
  assert.match(result.approve[2], /2 unsent comments stay/)
  assert.equal(result.send[0], 'Sends 2 comments to the agent in the conversation.')
  assert.match(result.send[1], /on scop\/scp-6 while the card stays in Review/)
})

test('approve spells out the project\'s approval step first', () => {
  const result = verdictConsequences({
    task: {
      statusId: 'review',
      thread: [],
      workspace: { worktree: { path: '/w', branch: 'scop/scp-6', base: 'main' } },
      pr: { number: 12, url: 'https://github.com/o/r/pull/12', title: 'x', state: 'OPEN', isDraft: true, trackedSince: '2026-11-12T00:00:00.000Z' },
    },
    project: { statuses, repoPath: '/r' },
    pending: [],
  })
  assert.match(result.approve[0], /Marks pull request #12 ready for review/)
  assert.equal(result.approve[1], 'Moves the card to Shipped.')
})

test('the lead keeps whole sentences, dots inside names included', () => {
  const text = 'In PaywallCopy.current the flag is read once per install, so a user keeps the same copy. ' + 'Padding sentence that runs long enough to need cutting. '.repeat(6)
  assert.equal(lead(text), 'In PaywallCopy.current the flag is read once per install, so a user keeps the same copy. Padding sentence that runs long enough to need cutting. Padding sentence that runs long enough to need cutting.')
})

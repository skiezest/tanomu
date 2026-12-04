import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { FileDiff } from '@shared/review'
import type { ReviewComment, ThreadEntry } from '@shared/types'
import { anchorText, reanchor, sideLines } from './anchor'
import { askPrompt, askedAnswers, commentReplies, onDiff, openInOrder, parseCommentReplies, placeComments, reconcileComments, reviewPrompt } from './comments'
import { freshLines, splitRows } from './diffChanges'

const at = '2026-11-10T12:00:00.000Z'

/** A one-hunk diff whose new side is `lines`, numbered from `start`, all added. */
function added(path: string, lines: string[], start = 1): FileDiff {
  return {
    path,
    status: 'modified',
    binary: false,
    hunks: [{ oldStart: start, oldLines: 0, newStart: start, newLines: lines.length, lines: lines.map((text, i) => ({ kind: 'add', newNo: start + i, text })) }],
  }
}

function comment(fields: Partial<ReviewComment>): ReviewComment {
  return { id: 'c1', ref: 1, path: 'a.ts', side: 'new', startLine: 2, endLine: 3, anchor: ['b', 'c'], text: 'Why?', state: 'pending', createdAt: at, ...fields }
}

test('re-anchors a comment by its text, nearest to where it was', () => {
  const lines = sideLines(added('a.ts', ['x', 'b', 'c', 'y', 'b', 'c'], 10), 'new')
  assert.deepEqual(reanchor({ startLine: 15, anchor: ['b', 'c'] }, lines), { startLine: 14, endLine: 15 })
  assert.deepEqual(reanchor({ startLine: 2, anchor: ['b', 'c'] }, lines), { startLine: 11, endLine: 12 })
  assert.equal(reanchor({ startLine: 2, anchor: ['b', 'z'] }, lines), undefined)
  assert.deepEqual(reanchor({ startLine: 1, anchor: ['c  '] }, lines), { startLine: 12, endLine: 12 }, 'trailing spaces are ignored')
  assert.deepEqual(anchorText(lines, 11, 12), ['b', 'c'])
})

test('does not match a run that spans a gap between hunks', () => {
  const diff: FileDiff = {
    path: 'a.ts',
    status: 'modified',
    binary: false,
    hunks: [
      { oldStart: 1, oldLines: 0, newStart: 1, newLines: 1, lines: [{ kind: 'add', newNo: 1, text: 'b' }] },
      { oldStart: 9, oldLines: 0, newStart: 9, newLines: 1, lines: [{ kind: 'add', newNo: 9, text: 'c' }] },
    ],
  }
  assert.equal(reanchor({ startLine: 1, anchor: ['b', 'c'] }, sideLines(diff, 'new')), undefined)
})

test('follows moved code, marks sent comments addressed when their lines change, leaves others outdated', () => {
  const moved = comment({ id: 'm' })
  const sent = comment({ id: 's', state: 'sent', sentAt: at, anchor: ['old line'], startLine: 4, endLine: 4 })
  const pendingGone = comment({ id: 'p', anchor: ['gone'], startLine: 1, endLine: 1 })
  const elsewhere = comment({ id: 'e', path: 'not-loaded.ts', state: 'sent' })
  const diffs = new Map([['a.ts', added('a.ts', ['new top', 'a', 'b', 'c', 'new line'])]])

  const next = reconcileComments([moved, sent, pendingGone, elsewhere], diffs)
  assert.deepEqual(
    next.map((c) => [c.id, c.state, c.startLine, c.endLine]),
    [
      ['m', 'pending', 3, 4],
      ['s', 'addressed', 4, 4],
      ['p', 'pending', 1, 1],
      ['e', 'sent', 2, 3],
    ],
  )
  assert.equal(placeComments(next, diffs).get('p')?.at, undefined, 'gone lines read as outdated')
  assert.equal(reconcileComments(next, diffs), next, 'a settled list comes back as is')

  const fileGone = reconcileComments([comment({ id: 'x', state: 'sent' })], new Map([['a.ts', null]]))
  assert.equal(fileGone[0].state, 'addressed')
})

test('writes one follow-up that quotes every comment, and reads the answers back', () => {
  const prompt = reviewPrompt(
    [
      comment({ ref: 3, path: 'Sources/Paywall.swift', startLine: 42, endLine: 42, anchor: ['    Text(price)'], text: 'Use the localized formatter.' }),
      comment({ ref: 4, side: 'old', path: 'b.ts', startLine: 7, endLine: 8, anchor: ['x', 'y'], text: 'Keep this\nplease' }),
    ],
    { note: 'Looks close.' },
  )
  assert.match(prompt, /\(C3, C4\)/)
  assert.doesNotMatch(prompt, /follow-up|pull request/)
  assert.match(prompt, /\*\*C3 · `Sources\/Paywall\.swift:42`\*\*\n```swift\n {4}Text\(price\)\n```\n> Use the localized formatter\./)
  assert.match(prompt, /C4 · `b\.ts:7-8`\*\* \(removed lines\)/)
  assert.match(prompt, /> Keep this\n> please/)
  assert.match(prompt, /Overall: Looks close\.$/)

  assert.deepEqual(
    [...parseCommentReplies('Done.\n\n- C3: Switched to `priceFormatter`.\n**C4** — Restored it.\nC5 nothing').entries()],
    [
      [3, 'Switched to `priceFormatter`.'],
      [4, 'Restored it.'],
    ],
  )

  const sent = comment({ id: 'c3', ref: 3, state: 'sent', sentAt: at })
  const thread: ThreadEntry[] = [
    { kind: 'message', id: '1', createdAt: '2026-11-10T11:00:00.000Z', author: 'agent', text: 'C3: too early' },
    { kind: 'message', id: '2', createdAt: '2026-11-10T12:05:00.000Z', author: 'agent', agent: { id: 'sub', name: 'Sub', parentId: 'lead' }, text: 'C3: from a subagent' },
    { kind: 'message', id: '3', createdAt: '2026-11-10T12:10:00.000Z', author: 'agent', text: 'C3: Fixed.' },
  ]
  assert.deepEqual([...commentReplies([sent], thread)], [['c3', 'Fixed.']])
})

test('a reopened comment goes again saying so, with the agent’s last answer quoted', () => {
  const reopened = comment({ id: 'c5', ref: 5, state: 'pending', sentAt: at, text: 'Why?' })
  const prompt = reviewPrompt([reopened], { answers: new Map([['c5', 'It’s needed for the cache.']]) })
  assert.match(prompt, /\*\*C5 · `a\.ts:2-3`\*\* · reopened: not done yet\n```ts\nb\nc\n```\n> Why\?\n\nYou answered before: It’s needed for the cache\.$/)
  assert.doesNotMatch(reviewPrompt([comment({ ref: 6 })], { answers: new Map([['c', 'x']]) }), /reopened|answered before/)
})

test('a batch for a task with an open pull request asks for a push, and names the diff a comment is on', () => {
  const onStack = comment({ ref: 7, material: 'm1' })
  const prompt = reviewPrompt([onStack, comment({ ref: 8 })], {
    pr: { number: 42, url: 'https://github.com/o/r/pull/42' },
    materials: [{ id: 'm1', kind: 'diff', title: 'Part 2: the view', base: 'feat-a', head: 'feat-b', createdAt: at }],
  })
  assert.match(prompt, /pull request #42 open \(https:\/\/github\.com\/o\/r\/pull\/42\)\. Once your changes are in, commit and push them/)
  assert.match(prompt, /\*\*C7 · `a\.ts:2-3`\*\* · on “Part 2: the view” \(feat-a\.\.feat-b\)\n/)
  assert.match(prompt, /\*\*C8 · `a\.ts:2-3`\*\*\n/)

  assert.equal(onDiff(onStack, 'm1'), true)
  assert.equal(onDiff(onStack, undefined), false)
  assert.equal(onDiff(comment({}), undefined), true)
})

test('a comment asked on its own names the open pull request to push to, and the diff of a stack it is on', () => {
  const pr = { number: 42, url: 'https://github.com/o/r/pull/42' }
  const materials = [{ id: 'm1', kind: 'diff' as const, title: 'Part 2', base: 'a', head: 'b', createdAt: at }]
  const prompt = askPrompt(comment({ material: 'm1', text: 'Rename it.' }), { pr, materials })
  assert.match(prompt, /^About `a\.ts:2-3` · on “Part 2” \(a\.\.b\):/)
  assert.match(prompt, /Rename it\.\n\nIf this asks for a change: This branch has pull request #42 open/)
  assert.doesNotMatch(askPrompt(comment({ text: 'Why?' })), /pull request|· on/)
})

test('finds the lines new since the last look and pairs lines for the split view', () => {
  const before = added('a.ts', ['a', 'b'])
  const after = added('a.ts', ['a', 'b2', 'c'])
  assert.deepEqual([...freshLines(before, after)].map((k) => k.split('\u0000')[1]), ['b2', 'c'])
  assert.equal(freshLines(undefined, after).size, 0)

  const rows = splitRows({
    oldStart: 1,
    oldLines: 3,
    newStart: 1,
    newLines: 2,
    lines: [
      { kind: 'context', oldNo: 1, newNo: 1, text: 'same' },
      { kind: 'del', oldNo: 2, text: 'old a' },
      { kind: 'del', oldNo: 3, text: 'old b' },
      { kind: 'add', newNo: 2, text: 'new a' },
    ],
  })
  assert.deepEqual(
    rows.map((r) => [r.left?.text, r.right?.text]),
    [
      ['same', 'same'],
      ['old a', 'new a'],
      ['old b', undefined],
    ],
  )
})

test('keeps an acted-on comment on its old lines for display when they still show', () => {
  const addressed = comment({ id: 'a', state: 'addressed', anchor: ['gone'], startLine: 2, endLine: 2 })
  const diffs = new Map([['a.ts', added('a.ts', ['x', 'replacement', 'y'])]])
  assert.equal(placeComments([addressed], diffs).get('a')?.at, undefined)
  assert.deepEqual(placeComments([addressed], diffs, true).get('a')?.at, { startLine: 2, endLine: 2 })
  assert.equal(placeComments([{ ...addressed, state: 'pending' }], diffs, true).get('a')?.at, undefined, 'unsent ones read as outdated')
})

test('a comment asked on its own quotes its lines like a message', () => {
  const asked = comment({ path: 'App/Paywall.swift', startLine: 4, endLine: 5, anchor: ['let a = 1', 'let b = 2'], text: '  Why two? ' })
  assert.equal(askPrompt(asked), 'About `App/Paywall.swift:4-5`:\n\n```swift\nlet a = 1\nlet b = 2\n```\n\nWhy two?')
  assert.equal(askPrompt({ ...asked, side: 'old', startLine: 9, endLine: 9, anchor: [] }), 'About `App/Paywall.swift:9` (removed lines):\n\nWhy two?')
})

test('an asked comment is answered by the last agent message of the turn that took it', () => {
  const sentAt = '2026-11-10T12:00:00.000Z'
  const q1 = comment({ id: 'q1', ref: 1, asked: true, state: 'sent', sentAt, text: 'Why once per install?' })
  const q2 = comment({ id: 'q2', ref: 2, asked: true, state: 'sent', sentAt: '2026-11-10T12:20:00.000Z', text: 'And the badge?' })
  const unsent = comment({ id: 'q3', ref: 3, asked: true, state: 'pending', text: 'Never sent' })
  const batched = comment({ id: 'c4', ref: 4, state: 'sent', sentAt, text: 'Rename it' })
  const message = (id: string, createdAt: string, author: 'user' | 'agent', text: string, parentId?: string): ThreadEntry => ({
    kind: 'message',
    id,
    createdAt: `2026-11-10T${createdAt}:00.000Z`,
    author,
    text,
    ...(parentId && { agent: { id: 'sub', name: 'Sub', parentId } }),
  })
  const thread: ThreadEntry[] = [
    message('0', '11:00', 'agent', 'Earlier work'),
    message('1', '12:01', 'user', askPrompt(q1)),
    message('2', '12:02', 'agent', 'Looking…'),
    message('3', '12:03', 'agent', 'from a subagent', 'lead'),
    message('4', '12:04', 'agent', 'It reads the flag **once**.\n\nNothing else depends on it.'),
    message('5', '12:21', 'user', askPrompt(q2)),
  ]
  const answers = askedAnswers([q1, q2, unsent, batched], thread)
  assert.deepEqual([...answers], [['q1', 'It reads the flag **once**.\n\nNothing else depends on it.']], 'a question not answered yet, unsent or batched has none')

  // Two questions queued and delivered together share the one answer.
  const together: ThreadEntry[] = [message('1', '12:01', 'user', askPrompt(q1)), message('2', '12:21', 'user', askPrompt(q2)), message('3', '12:22', 'agent', 'Both: yes.')]
  assert.deepEqual([...askedAnswers([q1, q2], together)], [['q1', 'Both: yes.'], ['q2', 'Both: yes.']])
})

test('open comments in reading order: by file in the diff, then by line', () => {
  const list = [
    comment({ id: 'a', path: 'b.ts', startLine: 9 }),
    comment({ id: 'b', path: 'a.ts', startLine: 30 }),
    comment({ id: 'c', path: 'a.ts', startLine: 2, state: 'resolved' }),
    comment({ id: 'd', path: 'a.ts', startLine: 4 }),
    comment({ id: 'e', path: 'gone.ts', startLine: 1 }),
  ]
  assert.deepEqual(openInOrder(list, ['a.ts', 'b.ts']).map((c) => c.id), ['d', 'b', 'a'])
})

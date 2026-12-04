import assert from 'node:assert/strict'
import { test } from 'node:test'
import { findPrUrl, parsePrUrl, prFeedbackBrief, readPullRequest, remotesInclude, type PrComment, type PrQueryResult } from './pull-requests'

const person = { login: 'maya', __typename: 'User' }
const bot = { login: 'github-actions', __typename: 'Bot' }
const comment = (id: string, body: string, createdAt = '2026-11-12T10:00:00Z', author: { login: string; __typename: string } = person) => ({ id, body, createdAt, url: `https://x/${id}`, author })

const base: PrQueryResult = { number: 7, url: 'https://github.com/o/r/pull/7', title: 'T', state: 'OPEN', reviewDecision: 'REVIEW_REQUIRED' }
const since = '2026-11-12T09:00:00Z'

test('unresolved threads are feedback until the agent has the last word', () => {
  const { feedback } = readPullRequest(
    {
      ...base,
      reviewThreads: {
        nodes: [
          { id: 't1', isResolved: false, path: 'a.swift', line: 4, comments: { nodes: [comment('c1', 'Use the token')] } },
          { id: 't2', isResolved: true, path: 'b.swift', line: 1, comments: { nodes: [comment('c2', 'Old')] } },
          { id: 't3', isResolved: false, path: 'c.swift', line: 2, comments: { nodes: [comment('c3', 'Rename this'), comment('c4', '🤖: Renamed.')] } },
          { id: 't4', isResolved: false, path: 'd.swift', line: 9, comments: { nodes: [comment('c5', 'Why?'), comment('c6', '🤖: Because.'), comment('c7', 'Still no')] } },
        ],
      },
    },
    since,
  )
  assert.deepEqual(feedback.map((f) => [f.key, f.threadId, f.path]), [
    ['c1', 't1', 'a.swift'],
    ['c7', 't4', 'd.swift'],
  ])
  assert.match(feedback[1].body, /^Still no\n\n> In reply to: Why\?/)
})

test('conversation comments count from when Tanomu started watching, and never from bots or the agent', () => {
  const { feedback } = readPullRequest(
    {
      ...base,
      comments: { nodes: [comment('old', 'Before', '2026-11-12T08:00:00Z'), comment('new', 'After'), comment('ci', 'Build passed', undefined, bot), comment('me', '🤖: Fixed')] },
      reviews: {
        nodes: [
          { ...comment('r-old', 'Please split this', '2026-11-12T08:00:00Z'), state: 'CHANGES_REQUESTED' },
          { ...comment('r-ok', 'Nice', undefined), state: 'APPROVED' },
          { ...comment('r-empty', ''), state: 'COMMENTED' },
          { ...comment('r-old-comment', 'fyi', '2026-11-12T08:30:00Z'), state: 'COMMENTED' },
        ],
      },
    },
    since,
  )
  assert.deepEqual(feedback.map((f) => f.key).sort(), ['new', 'r-old'])
})

test('PR links are found and parsed', () => {
  assert.equal(findPrUrl('Opened https://github.com/acme/app/pull/1875 for review.'), 'https://github.com/acme/app/pull/1875')
  assert.equal(findPrUrl('see https://github.com/acme/app/issues/3'), undefined)
  assert.deepEqual(parsePrUrl('https://github.com/acme/app/pull/1875'), { owner: 'acme', name: 'app', number: 1875 })
})

test('the brief numbers each comment and tells the agent how to answer it', () => {
  const comments: PrComment[] = [
    { key: 'k', ref: 2, prNumber: 7, state: 'sent', source: 'thread', author: 'maya', body: 'Use the token', url: 'https://x/k', createdAt: since, path: 'a.swift', line: 4, threadId: 't1' },
    { key: 'j', ref: 3, prNumber: 7, state: 'sent', source: 'comment', author: 'jonas', body: 'Add a test', url: 'https://x/j', createdAt: since },
  ]
  const brief = prFeedbackBrief(base, comments)
  assert.match(brief, /### R2 · @maya · a\.swift:4/)
  assert.match(brief, /### R3 · @jonas · PR conversation/)
  assert.match(brief, /scop_pr_reply/)
})

test('comments from people without write access are marked, so they never reach the agent by themselves', () => {
  const as = (id: string, authorAssociation: string, author = person) => ({ ...comment(id, `from ${id}`), authorAssociation, author })
  const { feedback } = readPullRequest(
    {
      ...base,
      comments: { nodes: [as('owner', 'OWNER'), as('member', 'MEMBER'), as('stranger', 'NONE'), as('contributor', 'CONTRIBUTOR'), comment('old-query', 'no association')] },
      reviewThreads: { nodes: [{ id: 't1', isResolved: false, path: 'a.swift', line: 1, comments: { nodes: [as('copilot', 'NONE', { login: 'copilot-pull-request-reviewer', __typename: 'Bot' })] } }] },
    },
    since,
  )
  const outsiders = Object.fromEntries(feedback.map((f) => [f.key, !!f.outsider]))
  assert.deepEqual(outsiders, { owner: false, member: false, stranger: true, contributor: true, 'old-query': false, copilot: false })
})

test('a PR link counts as the task’s own only when a remote points at its repository', () => {
  const remotes = 'origin\tgit@github.com:acme/acme-ios.git (fetch)\nfork\thttps://github.com/skiezest/scop (push)\n'
  assert.equal(remotesInclude(remotes, 'acme', 'acme-ios'), true)
  assert.equal(remotesInclude(remotes, 'Skiezest', 'scop'), true)
  assert.equal(remotesInclude(remotes, 'evil', 'acme-ios'), false)
  assert.equal(remotesInclude('', 'acme', 'x'), false)
})

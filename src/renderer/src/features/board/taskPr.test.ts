import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Task } from '@shared/types'
import { prStateLabel, taskPrLink, withoutTaskPr } from './taskPr'

const at = '2026-01-01T00:00:00.000Z'
const task = (patch: Partial<Task>) => ({ thread: [], description: '', ...patch }) as Pick<Task, 'pr' | 'thread' | 'review' | 'description'>
const said = (text: string, author: 'agent' | 'user' = 'agent') => ({ kind: 'message', id: text, createdAt: at, author, text }) as Task['thread'][number]

test('the watched pull request wins, with its state', () => {
  const pr = { number: 7, url: 'https://github.com/a/b/pull/7', title: 'Seven', state: 'OPEN' as const, isDraft: true, trackedSince: at }
  const found = taskPrLink(task({ pr, description: 'see https://github.com/a/b/pull/1' }))
  assert.equal(found?.number, 7)
  assert.equal(prStateLabel(found!), 'Draft')
})

test('a link the agent posted comes before the description, newest first', () => {
  const thread = [said('Opened https://github.com/a/b/pull/2'), said('Now https://github.com/a/b/pull/3.'), said('https://github.com/a/b/pull/9', 'user')]
  assert.deepEqual(taskPrLink(task({ thread, description: 'https://github.com/a/b/pull/1' })), { url: 'https://github.com/a/b/pull/3', number: 3 })
})

test('falls back to a link in the review materials, then the description', () => {
  const materials = [{ kind: 'link' as const, id: 'm', title: 'PR', url: 'https://github.com/a/b/pull/4/files', createdAt: at }]
  const description = 'Rebase https://github.com/a/b/pull/5 onto main'
  assert.equal(taskPrLink(task({ review: { comments: [], counter: 0, materials }, description }))?.number, 4)
  assert.equal(taskPrLink(task({ description }))?.url, 'https://github.com/a/b/pull/5')
  assert.equal(taskPrLink(task({ description: 'https://github.com/a/b/issues/5' })), undefined)
})

test('names the state of a watched pull request', () => {
  const base = { url: 'u', number: 1 }
  assert.equal(prStateLabel(base), undefined)
  assert.equal(prStateLabel({ ...base, state: 'OPEN' }), 'Open')
  assert.equal(prStateLabel({ ...base, state: 'OPEN', reviewDecision: 'APPROVED' }), 'Approved')
  assert.equal(prStateLabel({ ...base, state: 'MERGED', reviewDecision: 'APPROVED' }), 'Merged')
})

test('a result does not link the task’s own PR again, since the header has its button', () => {
  const pr = { url: 'https://github.com/acme/app/pull/101' }
  const links = ['https://github.com/acme/app/pull/101/files', 'https://github.com/Acme/App/pull/101', 'https://github.com/acme/app/pull/102', 'https://github.com/acme/web/pull/101', 'https://figma.com/file/x']
  assert.deepEqual(withoutTaskPr(links, pr), ['https://github.com/acme/app/pull/102', 'https://github.com/acme/web/pull/101', 'https://figma.com/file/x'])
  assert.deepEqual(withoutTaskPr(links, undefined), links)
})

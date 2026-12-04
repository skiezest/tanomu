import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CACHE_LIFETIME_MS, FRESH_AT_TOKENS, sessionToResume, type DelegateSession } from './sessions'

const now = 10 * 60 * 60_000
const session: DelegateSession = { id: 's', cwd: '/repo', endedAt: now - 5 * 60_000, contextTokens: 40_000 }

test('a recent, small session resumes in its own folder', () => {
  assert.equal(sessionToResume(session, '/repo', now), session)
  assert.equal(sessionToResume({ ...session, contextTokens: undefined }, '/repo', now)?.id, 's', 'a size it never learned is no reason to start over')
})

test('another folder, or no session yet, starts fresh', () => {
  assert.equal(sessionToResume(session, '/elsewhere', now), undefined)
  assert.equal(sessionToResume(undefined, '/repo', now), undefined)
})

test("once Claude Code's cache for it has run out, the Delegate starts fresh instead of writing the whole conversation again", () => {
  assert.equal(sessionToResume({ ...session, endedAt: now - CACHE_LIFETIME_MS - 1 }, '/repo', now), undefined)
  assert.equal(sessionToResume({ ...session, endedAt: now - CACHE_LIFETIME_MS + 1 }, '/repo', now)?.id, 's')
  assert.ok(CACHE_LIFETIME_MS < 60 * 60_000, 'a margin under the hour')
})

test('a session that grew large starts fresh', () => {
  assert.equal(sessionToResume({ ...session, contextTokens: FRESH_AT_TOKENS }, '/repo', now), undefined)
  assert.equal(sessionToResume({ ...session, contextTokens: FRESH_AT_TOKENS - 1 }, '/repo', now)?.id, 's')
})

test('after new work moves to another account, the Delegate starts fresh there: its session is in the other account’s folder', () => {
  const onMain = { ...session, account: 'main' }
  assert.equal(sessionToResume(onMain, '/repo', now, 'main'), onMain)
  assert.equal(sessionToResume(onMain, '/repo', now, 'work'), undefined)
})

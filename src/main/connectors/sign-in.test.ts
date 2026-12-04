import assert from 'node:assert/strict'
import { test } from 'node:test'
import { forwardedRequestHeaders, forwardedResponseHeaders } from './proxy-headers'
import { REFRESH_EARLY_MS, callbackPage, isFresh } from './sign-in'

const tokens = (expires_in?: number) => ({ access_token: 'a', token_type: 'Bearer', refresh_token: 'r', expires_in })

test('sign-in: a token is fresh until shortly before it runs out', () => {
  const savedAt = 1_000_000
  assert.equal(isFresh({ url: 'u', tokens: tokens(3600), savedAt }, savedAt + 1000), true)
  assert.equal(isFresh({ url: 'u', tokens: tokens(3600), savedAt }, savedAt + 3600_000 - REFRESH_EARLY_MS + 1), false)
  // One that never says when it runs out holds until the service turns it down.
  assert.equal(isFresh({ url: 'u', tokens: tokens(), savedAt }, savedAt + 10 ** 9), true)
  assert.equal(isFresh({ url: 'u' }, savedAt), false)
})

test('sign-in: the page the browser comes back to escapes what the service said', () => {
  assert.match(callbackPage(true), /Signed in/)
  const page = callbackPage(false, '<script>x</script>')
  assert.match(page, /Sign-in didn’t finish/)
  assert.doesNotMatch(page, /<script>x/)
})

test('proxy: the run’s own authorization and hop-by-hop headers stay behind', () => {
  assert.deepEqual(
    forwardedRequestHeaders({ host: '127.0.0.1:1', authorization: 'Bearer run', 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-session-id': 's1', 'mcp-protocol-version': '2025-06-18', connection: 'keep-alive', 'content-length': '12', 'x-multi': ['a', 'b'] }),
    { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-session-id': 's1', 'mcp-protocol-version': '2025-06-18', 'x-multi': 'a, b' },
  )
})

test('proxy: the service’s sign-in challenge and encodings stay behind', () => {
  const headers = new Headers({ 'content-type': 'text/event-stream', 'mcp-session-id': 's1', 'www-authenticate': 'Bearer resource_metadata="x"', 'content-encoding': 'gzip', 'content-length': '10' })
  assert.deepEqual(forwardedResponseHeaders(headers), { 'content-type': 'text/event-stream', 'mcp-session-id': 's1' })
})

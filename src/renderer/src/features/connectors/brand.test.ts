import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CONNECTORS } from '@shared/connectors'
import { connectorMark, customKind } from './brand'

test('marks: catalog ids and claude.ai names find their brand', () => {
  assert.deepEqual(connectorMark('linear'), { brand: 'linear' })
  assert.deepEqual(connectorMark('Slack'), { brand: 'slack' })
  assert.deepEqual(connectorMark('app-store-connect'), { brand: 'appstore' })
  assert.deepEqual(connectorMark('atlassian'), { brand: 'atlassian' })
  assert.deepEqual(connectorMark('Google Drive'), { brand: 'googledrive' })
  assert.deepEqual(connectorMark('Jira'), { brand: 'jira' })
})

test('marks: the rest get a glyph or their initial', () => {
  assert.deepEqual(connectorMark('xcodebuild'), { fallback: 'build', letter: 'X' })
  assert.deepEqual(connectorMark('context7'), { fallback: 'docs', letter: 'C' })
  assert.deepEqual(connectorMark('Amplitude'), { fallback: 'letter', letter: 'A' })
  assert.deepEqual(connectorMark('  ünicode'), { fallback: 'letter', letter: 'Ü' })
  // A server the user added never borrows a brand, even when it is called "github".
  assert.deepEqual(connectorMark('github', { url: true }), { fallback: 'url', letter: 'G' })
  assert.deepEqual(connectorMark('jira', { url: false }), { fallback: 'command', letter: 'J' })
})

test('marks: every catalog connector has one', () => {
  for (const spec of CONNECTORS) assert.ok(connectorMark(spec.id), spec.id)
})

test('marks: a custom server is a URL when its target is a host', () => {
  assert.deepEqual(customKind('mcp.example.com'), { url: true })
  assert.deepEqual(customKind('localhost.dev:8080'), { url: true })
  assert.deepEqual(customKind('npx -y some-mcp'), { url: false })
  assert.deepEqual(customKind('./server.py'), { url: false })
  assert.deepEqual(customKind('uvx'), { url: false })
})

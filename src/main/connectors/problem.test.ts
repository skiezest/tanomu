import assert from 'node:assert/strict'
import { test } from 'node:test'
import { startProblem } from './problem'

const npx = { command: 'npx', args: ['-y', 'x'], env: {} }
const figma = { type: 'http' as const, url: 'http://127.0.0.1:3845/mcp', headers: {} }
const linear = { type: 'http' as const, url: 'https://mcp.linear.app/mcp', headers: {} }

test('a missing command says what to install', () => {
  assert.equal(startProblem(npx, Object.assign(new Error('spawn npx ENOENT'), { code: 'ENOENT' })), '`npx` wasn’t found on this Mac. Install Node, then try again.')
  assert.equal(startProblem({ ...npx, command: 'my-server' }, new Error('spawn my-server ENOENT')), '`my-server` wasn’t found on this Mac.')
})

test('a server that quits or never answers', () => {
  assert.equal(startProblem(npx, new Error('Connection closed')), 'The server quit as it started. Check what it needs, then try again.')
  assert.equal(startProblem(npx, new Error('timeout')), 'The server didn’t answer in time.')
})

test('a URL: refused token, closed local app, unreachable host', () => {
  assert.equal(startProblem(linear, Object.assign(new Error('Error POSTing to endpoint (HTTP 401)'), { code: 401 })), 'The server refused the token.')
  assert.equal(startProblem(figma, new TypeError('fetch failed')), 'Nothing is answering on this Mac yet. Open the app and turn its server on.')
  assert.equal(startProblem(linear, new TypeError('fetch failed')), 'Couldn’t reach mcp.linear.app.')
})

test('anything else is the first line of the error', () => {
  assert.equal(startProblem(npx, new Error('bad config\n  at x')), 'bad config')
})

import assert from 'node:assert/strict'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { after, before, test } from 'node:test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { SignInCancelled, SignInNeeded, createSignIns } from './oauth-flow'
import { openProxy } from './proxy'
import type { SignIn } from './sign-in'

/**
 * The whole sign-in, end to end, against a stand-in service that does what Linear's and Notion's
 * do: OAuth discovery, dynamic client registration, PKCE, refresh tokens that rotate, and an MCP
 * endpoint that turns down anything without a live token.
 */

let base = ''
const live = new Set<string>()
const refreshTokens = new Set<string>()
const seen: string[] = []
let issued = 0
const server = createServer((request, response) => void handle(request, response))

const json = (response: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) =>
  response.writeHead(status, { 'content-type': 'application/json', ...headers }).end(JSON.stringify(body))

async function body(request: IncomingMessage): Promise<string> {
  let text = ''
  for await (const chunk of request) text += chunk
  return text
}

async function handle(request: IncomingMessage, response: ServerResponse) {
  const url = new URL(request.url ?? '/', base)
  if (url.pathname.startsWith('/.well-known/oauth-protected-resource')) return json(response, 200, { resource: `${base}/mcp`, authorization_servers: [base] })
  if (url.pathname.startsWith('/.well-known/oauth-authorization-server'))
    return json(response, 200, {
      issuer: base,
      authorization_endpoint: `${base}/authorize`,
      token_endpoint: `${base}/token`,
      registration_endpoint: `${base}/register`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
    })
  if (url.pathname === '/register') return json(response, 201, { ...JSON.parse(await body(request)), client_id: 'scop-client' })
  if (url.pathname === '/authorize') {
    // The user signs in and the service sends them back with a code.
    const back = new URL(url.searchParams.get('redirect_uri')!)
    back.searchParams.set('code', 'the-code')
    back.searchParams.set('state', url.searchParams.get('state')!)
    return void response.writeHead(302, { location: back.toString() }).end()
  }
  if (url.pathname === '/token') {
    const form = new URLSearchParams(await body(request))
    const ok = form.get('grant_type') === 'authorization_code' ? form.get('code') === 'the-code' && !!form.get('code_verifier') : refreshTokens.delete(form.get('refresh_token') ?? '')
    if (!ok) return json(response, 400, { error: 'invalid_grant' })
    issued += 1
    live.add(`access-${issued}`)
    refreshTokens.add(`refresh-${issued}`)
    return json(response, 200, { access_token: `access-${issued}`, refresh_token: `refresh-${issued}`, token_type: 'Bearer', expires_in: 3600 })
  }
  if (url.pathname === '/mcp') {
    const token = request.headers.authorization?.replace(/^Bearer /, '') ?? ''
    seen.push(token)
    if (!live.has(token)) return json(response, 401, { error: 'invalid_token' }, { 'www-authenticate': `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource"` })
    if (request.method !== 'POST') return void response.writeHead(405).end()
    const message = JSON.parse(await body(request)) as { id?: number; method: string }
    if (message.id === undefined) return void response.writeHead(202).end()
    const result =
      message.method === 'initialize'
        ? { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'stand-in', version: '1' } }
        : { tools: [{ name: 'search_issues', inputSchema: { type: 'object' } }] }
    return json(response, 200, { jsonrpc: '2.0', id: message.id, result })
  }
  response.writeHead(404).end()
}

const kept = new Map<string, SignIn>()
const store = { load: async (id: string) => kept.get(id), save: async (id: string, signIn: SignIn) => void kept.set(id, signIn) }
let cameBack = 0
// "The browser": follows the sign-in page to Scop's localhost page, as a user signing in would.
const signIns = createSignIns(store, async (url) => void (await fetch(url)), () => (cameBack += 1))

before(async () => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
after(() => {
  server.close()
  server.closeAllConnections()
})

async function listTools(url: string): Promise<number> {
  const client = new Client({ name: 'cli', version: '1' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { authorization: 'Bearer run-key-that-must-not-leave' } } }))
  try {
    return (await client.listTools()).tools.length
  } finally {
    await client.close()
  }
}

test('sign-in: registers, opens the page, takes the code back and keeps the tokens', async () => {
  await signIns.signInTo('linear', `${base}/mcp`)
  assert.equal(kept.get('linear')?.tokens?.access_token, 'access-1')
  assert.equal(kept.get('linear')?.client?.client_id, 'scop-client')
  assert.equal(cameBack, 1)
  assert.equal(await signIns.accessToken('linear'), 'access-1')
})

test('sign-in: cancelling stops waiting for a page the user closed, and keeps no sign-in', async () => {
  let opened = false
  const closedTab = createSignIns(store, async () => void (opened = true))
  const attempt = closedTab.signInTo('notion', `${base}/mcp`)
  while (!opened) await new Promise((resolve) => setTimeout(resolve, 5))
  closedTab.cancelSignIn('notion')
  await assert.rejects(attempt, SignInCancelled)
  assert.equal(kept.get('notion')?.tokens, undefined)
  // Nothing is left waiting: signing in again starts afresh.
  closedTab.cancelSignIn('notion')
})

test('proxy: a run reaches the service with Tanomu’s token, and a turned-down one is refreshed in place', async () => {
  const rejected: string[] = []
  const proxy = await openProxy({
    linear: { url: `${base}/mcp`, token: (force) => signIns.accessToken('linear', force).catch(() => undefined), rejected: () => rejected.push('linear') },
  })
  assert.match(proxy.urls.linear, /^http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{48}\/linear$/)
  seen.length = 0
  assert.equal(await listTools(proxy.urls.linear), 1)
  assert.ok(seen.length > 0 && seen.every((token) => token === 'access-1'), 'the run’s own key never reaches the service')

  // The service drops the token mid-run: the next request refreshes it, and the refresh token rotates.
  live.delete('access-1')
  assert.equal(await listTools(proxy.urls.linear), 1)
  assert.equal(kept.get('linear')?.tokens?.access_token, 'access-2')
  assert.equal(kept.get('linear')?.tokens?.refresh_token, 'refresh-2')
  assert.deepEqual(rejected, [])

  // The service turns the refresh down too: only signing in again helps, and Scop says so.
  live.delete('access-2')
  refreshTokens.clear()
  await assert.rejects(listTools(proxy.urls.linear))
  assert.deepEqual(rejected, ['linear'])
  await assert.rejects(signIns.accessToken('linear', true), SignInNeeded)

  // A run that ended can't use the proxy any more.
  proxy.close()
  assert.equal((await fetch(proxy.urls.linear, { method: 'POST' })).status, 404)
})

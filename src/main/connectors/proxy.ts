import { randomBytes } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { Readable } from 'node:stream'
import { forwardedRequestHeaders, forwardedResponseHeaders } from './proxy-headers'

/**
 * A localhost proxy for the connectors Scop signed in to. A run's config names
 * `http://127.0.0.1:<port>/<run key>/<connector>` instead of the service, so no token is written
 * anywhere a run can read, and each request goes out with a fresh access token: a sign-in that
 * expires an hour into a long task is refreshed in place.
 */

export interface ProxyTarget {
  /** The service's MCP endpoint. */
  url: string
  /** A usable access token (`force` after the service turned the last one down), or undefined when only signing in again helps. Throws when the service is out of reach. */
  token(force: boolean): Promise<string | undefined>
  /** The service turned down a fresh token too: the user has to sign in again. */
  rejected(): void
}

const MAX_BODY_BYTES = 8 * 1024 * 1024

const runs = new Map<string, Map<string, ProxyTarget>>()
let listening: Promise<string> | undefined

/** Registers a run's signed-in connectors. Returns the URL each one is reached at, and a way to drop them when the run ends. */
export async function openProxy(targets: Record<string, ProxyTarget>): Promise<{ urls: Record<string, string>; close(): void }> {
  if (!Object.keys(targets).length) return { urls: {}, close: () => undefined }
  const base = await (listening ??= listen())
  const key = randomBytes(24).toString('hex')
  runs.set(key, new Map(Object.entries(targets)))
  const urls = Object.fromEntries(Object.keys(targets).map((id) => [id, `${base}/${key}/${encodeURIComponent(id)}`]))
  return { urls, close: () => void runs.delete(key) }
}

function listen(): Promise<string> {
  const created = createServer((request, response) => {
    void forward(request, response).catch(() => {
      if (!response.headersSent) response.writeHead(502, { 'content-type': 'application/json' })
      response.end()
    })
  })
  return new Promise((resolve, reject) => {
    created.once('error', reject)
    // It never keeps Scop (or a test) running on its own.
    created.unref()
    created.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${(created.address() as AddressInfo).port}`))
  })
}

async function readBody(request: IncomingMessage): Promise<Buffer | undefined> {
  if (request.method === 'GET' || request.method === 'HEAD') return undefined
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of request) {
    size += (chunk as Buffer).length
    if (size > MAX_BODY_BYTES) throw new Error('too large')
    chunks.push(chunk as Buffer)
  }
  return Buffer.concat(chunks)
}

async function forward(request: IncomingMessage, response: ServerResponse): Promise<void> {
  const [, key, id] = (request.url ?? '').split('?')[0].split('/').map(decodeURIComponent)
  const target = runs.get(key)?.get(id)
  if (!target) return void response.writeHead(404).end()

  const body = await readBody(request)
  const abort = new AbortController()
  response.on('close', () => abort.abort())
  const send = (token: string) =>
    fetch(target.url, {
      method: request.method,
      headers: { ...forwardedRequestHeaders(request.headers), authorization: `Bearer ${token}` },
      body: body && new Uint8Array(body),
      signal: abort.signal,
      redirect: 'follow',
    })
  const signInAgain = () => {
    target.rejected()
    response.writeHead(401, { 'content-type': 'application/json' }).end(JSON.stringify({ error: 'Sign in to this connector again in Tanomu’s Settings › Integrations.' }))
  }

  const first = await target.token(false)
  if (!first) return signInAgain()
  let upstream = await send(first)
  if (upstream.status === 401) {
    await upstream.body?.cancel()
    const fresh = await target.token(true)
    if (!fresh) return signInAgain()
    upstream = await send(fresh)
    if (upstream.status === 401) {
      await upstream.body?.cancel()
      return signInAgain()
    }
  }

  response.writeHead(upstream.status, forwardedResponseHeaders(upstream.headers))
  if (!upstream.body) return void response.end()
  Readable.fromWeb(upstream.body as import('node:stream/web').ReadableStream).on('error', () => response.end()).pipe(response)
}

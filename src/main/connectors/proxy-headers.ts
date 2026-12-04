import type { IncomingHttpHeaders } from 'node:http'

/**
 * Which headers the connector proxy passes on. Pure. The run's own authorization never leaves
 * this Mac (the proxy sets the service's), and hop-by-hop headers stay with their hop. fetch
 * decodes compressed bodies, so the length and encoding the service sent no longer hold.
 */
const DROP_REQUEST = new Set(['host', 'authorization', 'connection', 'keep-alive', 'content-length', 'transfer-encoding', 'accept-encoding', 'upgrade', 'proxy-authorization', 'cookie'])
const DROP_RESPONSE = new Set(['connection', 'keep-alive', 'content-length', 'content-encoding', 'transfer-encoding', 'www-authenticate', 'set-cookie'])

export function forwardedRequestHeaders(headers: IncomingHttpHeaders): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [name, value] of Object.entries(headers)) {
    if (value === undefined || DROP_REQUEST.has(name.toLowerCase())) continue
    out[name] = Array.isArray(value) ? value.join(', ') : value
  }
  return out
}

/**
 * The service's www-authenticate is dropped too: it points at the service's own sign-in, and a CLI
 * that followed it would start a second one. Scop's Settings is where the user signs in again.
 */
export function forwardedResponseHeaders(headers: Headers): Record<string, string> {
  const out: Record<string, string> = {}
  headers.forEach((value, name) => {
    if (!DROP_RESPONSE.has(name.toLowerCase())) out[name] = value
  })
  return out
}

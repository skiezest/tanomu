import type { McpServer } from '@shared/connectors'

/** Why a server didn't start, in words that say what to do. Pure. */
export function startProblem(server: McpServer, error: unknown, signedIn = false): string {
  const message = error instanceof Error ? error.message : String(error)
  const code = (error as { code?: unknown } | undefined)?.code
  if (message === 'timeout') return 'The server didn’t answer in time.'
  if (signedIn && (message === 'Sign in again.' || code === 401 || /\b401\b|unauthori[sz]ed|invalid_token/i.test(message))) return 'The sign-in ran out. Sign in again.'
  if ('command' in server) {
    if (code === 'ENOENT' || /ENOENT/.test(message)) return `\`${server.command}\` wasn’t found on this Mac.${INSTALL[server.command] ?? ''}`
    if (/closed|EPIPE/i.test(message)) return 'The server quit as it started. Check what it needs, then try again.'
    return clip(message)
  }
  if (code === 401 || code === 403 || /\b(401|403)\b|unauthori[sz]ed|forbidden/i.test(message)) return 'The server refused the token.'
  if (/fetch failed|ECONNREFUSED|ENOTFOUND|network/i.test(message)) {
    const host = new URL(server.url).hostname
    return host === '127.0.0.1' || host === 'localhost' ? 'Nothing is answering on this Mac yet. Open the app and turn its server on.' : `Couldn’t reach ${host}.`
  }
  return clip(message)
}

const INSTALL: Record<string, string> = {
  npx: ' Install Node, then try again.',
  uvx: ' Install uv, then try again.',
  xcrun: ' Install Xcode, then try again.',
}

const clip = (text: string) => {
  const line = text.split('\n')[0].trim()
  return line.length > 140 ? `${line.slice(0, 140)}…` : line
}

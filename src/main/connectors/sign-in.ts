import type { OAuthClientInformationMixed, OAuthTokens } from '@modelcontextprotocol/sdk/shared/auth.js'

/** One connector's sign-in, as kept (encrypted) on this Mac. Pure helpers for ./oauth. */
export interface SignIn {
  /** The MCP server signed in to. */
  url: string
  /** The localhost page the sign-in came back to, as registered with the service. */
  redirect?: string
  /** What the service registered Scop as. */
  client?: OAuthClientInformationMixed
  tokens?: OAuthTokens
  /** When the tokens were saved (ms), to tell when the access token runs out. */
  savedAt?: number
}

/** Refresh this long before the service says the token runs out, so a request never carries a dead one. */
export const REFRESH_EARLY_MS = 2 * 60_000

/** The access token is good for a while yet. One that never says when it runs out is good until the service turns it down. */
export function isFresh(signIn: SignIn, now: number): boolean {
  const lifetime = signIn.tokens?.expires_in
  if (!signIn.tokens?.access_token) return false
  if (!lifetime || !signIn.savedAt) return true
  return signIn.savedAt + lifetime * 1000 - REFRESH_EARLY_MS > now
}

const escape = (text: string) => text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`)

/** The page the browser shows once the service sends the user back. */
export function callbackPage(ok: boolean, problem?: string): string {
  const title = ok ? 'Signed in' : 'Sign-in didn’t finish'
  const body = ok ? 'You can close this tab and go back to Tanomu.' : `${problem ? `${escape(problem)}. ` : ''}Go back to Tanomu and try again.`
  return `<!doctype html><meta charset="utf-8"><title>${title}</title><style>:root{color-scheme:light dark;font:15px/1.5 -apple-system,system-ui,sans-serif}body{display:grid;place-items:center;min-height:90vh;margin:0}main{text-align:center;max-width:28rem}h1{font-size:20px;font-weight:600;margin:0 0 6px}p{margin:0;opacity:.7}</style><main><h1>${title}</h1><p>${body}</p></main>`
}

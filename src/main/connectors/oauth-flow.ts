import { randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { auth, type OAuthClientProvider } from '@modelcontextprotocol/sdk/client/auth.js'
import { OAuthError } from '@modelcontextprotocol/sdk/server/auth/errors.js'
import type { OAuthClientInformationMixed, OAuthClientMetadata, OAuthTokens } from '@modelcontextprotocol/sdk/shared/auth.js'
import { callbackPage, isFresh, type SignIn } from './sign-in'

/**
 * Signing in to a remote MCP server the way the MCP spec has it: Scop registers itself with the
 * service (dynamic client registration), opens the service's own sign-in page in the browser,
 * takes the code back on a one-off localhost page, and keeps the tokens. No Electron here, so a
 * test can run the whole flow against a stand-in service; ./oauth adds the keychain and browser.
 */

/** How long the sign-in page may stay open before Scop stops waiting. */
const SIGN_IN_TIMEOUT_MS = 10 * 60_000

/** Where sign-ins are kept, by connector id. */
export interface SignInStore {
  load(id: string): Promise<SignIn | undefined>
  save(id: string, signIn: SignIn): Promise<void>
}

/** Thrown where a refresh can't go on without the user: Scop never opens a browser on its own. */
export class SignInNeeded extends Error {
  constructor() {
    super('Sign in again.')
  }
}

/**
 * The SDK's view of one connector's sign-in. A refresh still names the page the sign-in came back
 * to (the SDK reads a provider without one as a machine-to-machine client), but never opens one.
 */
class Provider implements OAuthClientProvider {
  private verifier = ''

  constructor(
    private readonly store: SignInStore,
    private readonly open: (url: string) => Promise<void>,
    private readonly id: string,
    private signIn: SignIn,
    private readonly interactive: boolean,
    private readonly nonce = randomBytes(16).toString('hex'),
  ) {}

  private get redirect() {
    return this.signIn.redirect ?? 'http://127.0.0.1/callback'
  }

  get redirectUrl() {
    return this.redirect
  }

  get clientMetadata(): OAuthClientMetadata {
    return {
      client_name: 'Tanomu',
      client_uri: 'https://scop.app',
      redirect_uris: [this.redirect],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    }
  }

  state() {
    return this.nonce
  }

  clientInformation() {
    return this.signIn.client
  }

  async saveClientInformation(client: OAuthClientInformationMixed) {
    this.signIn = { ...this.signIn, client }
    await this.store.save(this.id, this.signIn)
  }

  tokens() {
    return this.signIn.tokens
  }

  async saveTokens(tokens: OAuthTokens) {
    // A refresh may leave the refresh token out: the old one still holds.
    this.signIn = { ...this.signIn, tokens: { ...tokens, refresh_token: tokens.refresh_token ?? this.signIn.tokens?.refresh_token }, savedAt: Date.now() }
    await this.store.save(this.id, this.signIn)
  }

  async redirectToAuthorization(url: URL) {
    if (!this.interactive) throw new SignInNeeded()
    await this.open(url.toString())
  }

  saveCodeVerifier(verifier: string) {
    this.verifier = verifier
  }

  codeVerifier() {
    return this.verifier
  }

  async invalidateCredentials(scope: 'all' | 'client' | 'tokens' | 'verifier' | 'discovery') {
    if (scope === 'verifier' || scope === 'discovery') return
    this.signIn = { url: this.signIn.url, redirect: this.signIn.redirect, client: scope === 'tokens' ? this.signIn.client : undefined, tokens: scope === 'client' ? this.signIn.tokens : undefined }
    await this.store.save(this.id, this.signIn)
  }

  get current() {
    return this.signIn
  }
}

/** The user stopped waiting for the sign-in page. */
export class SignInCancelled extends Error {
  constructor() {
    super('Sign-in cancelled.')
  }
}

/** A one-off page on localhost that takes the code the service sends back. */
function callback(nonce: string): Promise<{ url: string; code: Promise<string>; cancel(): void; close(): void }> {
  let settle!: { resolve(code: string): void; reject(error: Error): void }
  const code = new Promise<string>((resolve, reject) => (settle = { resolve, reject }))
  void code.catch(() => undefined) // Read by signInTo; a page answered after it gave up is no error.
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1')
    if (url.pathname !== '/callback') return void response.writeHead(404).end()
    const error = url.searchParams.get('error_description') ?? url.searchParams.get('error')
    const got = url.searchParams.get('code')
    const ok = !error && !!got && url.searchParams.get('state') === nonce
    response.writeHead(ok ? 200 : 400, { 'content-type': 'text/html; charset=utf-8' }).end(callbackPage(ok, error ?? undefined))
    if (ok) settle.resolve(got)
    else settle.reject(new Error(error ? `The service said: ${error}` : 'The sign-in page sent back something Tanomu didn’t ask for.'))
  })
  const timer = setTimeout(() => settle.reject(new Error('The sign-in page was open too long. Try again.')), SIGN_IN_TIMEOUT_MS)
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () =>
      resolve({
        url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/callback`,
        code,
        cancel: () => settle.reject(new SignInCancelled()),
        close: () => {
          clearTimeout(timer)
          server.close()
          server.closeAllConnections()
        },
      }),
    )
  })
}

/**
 * Sign-ins kept in `store`. `open` shows the service's page in the browser; `signedIn` runs once
 * the user comes back from it (Scop brings its window forward).
 */
export function createSignIns(store: SignInStore, open: (url: string) => Promise<void>, signedIn?: () => void) {
  const signingIn = new Map<string, Promise<void>>()
  const cancels = new Map<string, () => void>()

  /**
   * Opens the service's sign-in page and waits for the user to come back. A fresh registration
   * every time: the localhost page's port is new each time, and the service checks it.
   */
  function signInTo(id: string, serverUrl: string): Promise<void> {
    const pending = signingIn.get(id)
    if (pending) return pending
    const attempt = (async () => {
      const nonce = randomBytes(16).toString('hex')
      const page = await callback(nonce)
      cancels.set(id, page.cancel)
      const interactive = new Provider(store, open, id, { url: serverUrl, redirect: page.url }, true, nonce)
      try {
        const first = await auth(interactive, { serverUrl })
        if (first === 'REDIRECT') {
          const code = await page.code
          await auth(interactive, { serverUrl, authorizationCode: code })
        }
        if (!interactive.current.tokens) throw new Error('The service didn’t hand over a sign-in.')
        signedIn?.()
      } finally {
        cancels.delete(id)
        page.close()
      }
    })().finally(() => signingIn.delete(id))
    signingIn.set(id, attempt)
    return attempt
  }

  /** Stops waiting for a sign-in page the user closed or gave up on: signInTo rejects with SignInCancelled. */
  function cancelSignIn(id: string): void {
    cancels.get(id)?.()
  }

  const refreshing = new Map<string, Promise<string>>()

  /**
   * A usable access token for a signed-in connector, refreshed when it is about to run out (or
   * `force`d after the service turned it down). Concurrent callers share one refresh, since services
   * rotate refresh tokens. Throws SignInNeeded when only the user can fix it.
   */
  async function accessToken(id: string, force = false): Promise<string> {
    const signIn = await store.load(id)
    if (!signIn?.tokens) throw new SignInNeeded()
    if (!force && isFresh(signIn, Date.now())) return signIn.tokens.access_token
    const pending = refreshing.get(id)
    if (pending) return pending
    const attempt = (async () => {
      if (!signIn.tokens?.refresh_token) throw new SignInNeeded()
      const provider = new Provider(store, open, id, signIn, false)
      // The service turning the refresh down (an OAuth error) needs the user; being out of reach doesn't.
      const result = await auth(provider, { serverUrl: signIn.url }).catch((error: unknown) => {
        throw error instanceof OAuthError ? new SignInNeeded() : error
      })
      const token = provider.current.tokens?.access_token
      if (result !== 'AUTHORIZED' || !token) throw new SignInNeeded()
      return token
    })().finally(() => refreshing.delete(id))
    refreshing.set(id, attempt)
    return attempt
  }

  return { signInTo, cancelSignIn, accessToken }
}

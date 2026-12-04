import { mkdir, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { safeStorage } from 'electron'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { catalogServer, connectorSpec, customServer, signInUrl, usedIn, type ClaudeAiPick, type ConnectorProjects, type ConnectorsStatus, type CustomConnector, type McpServer } from '@shared/connectors'
import { agentEnv } from '../agent/shell-env'
import type { AreaHandlers } from '../ipc-contract'
import { JsonFile } from '../json-file'
import { safeSegment, userDataPath } from '../paths'
import { claudeAiPick, claudeAiStatus, refreshClaudeAi, setClaudeAiProjects } from './claude-ai'

export { refreshClaudeAi }
import { SignInCancelled, SignInNeeded, accessToken, cancelSignIn, forgetSignIn, signInTo } from './oauth'
import { startProblem } from './problem'
import { openProxy, type ProxyTarget } from './proxy'

/** A first `npx -y` downloads the package, so starting a server can take a while. */
const CHECK_TIMEOUT_MS = 90_000

/**
 * Connectors that are on. The server (command, environment, headers: where the tokens are) never
 * reaches the renderer: it's kept here, encrypted with the macOS keychain, like the link tokens.
 */
interface StoredConnector {
  /** The McpServer as JSON. */
  server: string
  /** "safe" when encrypted with safeStorage (base64), "plain" where that isn't available. */
  encoding: 'safe' | 'plain'
  tools?: number
  problem?: string
  /** Set for the user's own servers. */
  custom?: CustomConnector
  /** Signed in through the service's page: the server's URL is reached through the proxy, with Scop's tokens. */
  signedIn?: boolean
  /** The projects whose runs get it. Connectors from before SCP-56 have none and stay on everywhere. */
  projects?: ConnectorProjects
}

type Stored = Record<string, StoredConnector>

const store = new JsonFile<Stored>(userDataPath('connectors.json'))

async function readStore(): Promise<Stored> {
  return (await store.read()) ?? {}
}

function seal(server: McpServer): Pick<StoredConnector, 'server' | 'encoding'> {
  const json = JSON.stringify(server)
  return safeStorage.isEncryptionAvailable() ? { server: safeStorage.encryptString(json).toString('base64'), encoding: 'safe' } : { server: json, encoding: 'plain' }
}

function open(stored: StoredConnector): McpServer {
  return JSON.parse(stored.encoding === 'safe' ? safeStorage.decryptString(Buffer.from(stored.server, 'base64')) : stored.server) as McpServer
}

const projectsOf = (entry: StoredConnector): ConnectorProjects => entry.projects ?? 'all'

async function status(): Promise<ConnectorsStatus> {
  const stored = await readStore()
  const result: ConnectorsStatus = { states: {}, custom: [], claudeAi: await claudeAiStatus() }
  for (const [id, entry] of Object.entries(stored)) {
    result.states[id] = { on: true, tools: entry.tools, problem: entry.problem, signedIn: entry.signedIn, projects: projectsOf(entry) }
    if (entry.custom) result.custom.push(entry.custom)
  }
  return result
}

/** "~/keys/x.p8" as typed in a field: servers get real paths. */
const expandHome = (value: string) => (value === '~' || value.startsWith('~/') ? join(homedir(), value.slice(1)) : value)

/** The server as a check reaches it: a signed-in one carries a fresh token. */
async function reachable(id: string, entry: StoredConnector): Promise<McpServer> {
  const server = open(entry)
  if (!entry.signedIn || 'command' in server) return server
  return { ...server, headers: { ...server.headers, Authorization: `Bearer ${await accessToken(id)}` } }
}

/** Starts the server the way an agent's CLI would and counts its tools. */
async function countTools(server: McpServer): Promise<number> {
  const client = new Client({ name: 'tanomu', version: '1.0.0' })
  const transport =
    'command' in server
      ? new StdioClientTransport({ command: server.command, args: server.args, env: { ...definedEnv(await agentEnv()), ...server.env }, stderr: 'ignore' })
      : new StreamableHTTPClientTransport(new URL(server.url), { requestInit: { headers: server.headers } })
  let timer: NodeJS.Timeout | undefined
  try {
    return await Promise.race([
      client.connect(transport).then(async () => (await client.listTools()).tools.length),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), CHECK_TIMEOUT_MS)
      }),
    ])
  } finally {
    clearTimeout(timer)
    await client.close().catch(() => undefined)
  }
}

const definedEnv = (env: NodeJS.ProcessEnv) => Object.fromEntries(Object.entries(env).filter((pair): pair is [string, string] => pair[1] !== undefined))

/** Checks one connector and records how it went. A connector stays on when the check fails: Figma may just be closed. */
async function check(id: string): Promise<void> {
  const entry = (await readStore())[id]
  if (!entry) return
  const server = open(entry)
  const result = await reachable(id, entry)
    .then(countTools)
    .then(
      (tools) => ({ tools, problem: undefined }),
      (error: unknown) => ({ tools: undefined, problem: startProblem(server, error, entry.signedIn) }),
    )
  const stored = await readStore()
  if (!stored[id]) return // Turned off while it was starting.
  await store.write({ ...stored, [id]: { ...stored[id], ...result } })
}

/** Turns a connector on (or updates it), keeping the projects it already had. A new one goes to every project: turning it on is the user asking for it. */
async function save(id: string, server: McpServer, extra: Pick<StoredConnector, 'custom' | 'signedIn'> = {}): Promise<ConnectorsStatus> {
  const stored = await readStore()
  await store.write({ ...stored, [id]: { ...seal(server), ...extra, projects: stored[id]?.projects ?? 'all' } })
  await check(id)
  return status()
}

async function remove(id: string): Promise<ConnectorsStatus> {
  const stored = await readStore()
  delete stored[id]
  await store.write(stored)
  await forgetSignIn(id)
  return status()
}

/** A URL server that turns requests down until someone signs in, and says where (the MCP spec's 401 with OAuth). */
async function wantsSignIn(url: string): Promise<boolean> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'tanomu', version: '1.0.0' } } }),
    signal: AbortSignal.timeout(15_000),
  }).catch(() => undefined)
  await response?.body?.cancel().catch(() => undefined)
  return response?.status === 401
}

/** Settings › Integrations. `claudePath` finds the Claude Code that lists the claude.ai connectors. */
export function createConnectorsHandlers(claudePath: () => string): AreaHandlers<'connectors'> {
  return {
    async status() {
      void refreshClaudeAi(claudePath(), true)
      return status()
    },

    async turnOn(id, values) {
      const spec = connectorSpec(id)
      if (!spec) throw new Error('Tanomu doesn’t know that connector.')
      const built = catalogServer(spec, Object.fromEntries(Object.entries(values).map(([key, value]) => [key, expandHome(value.trim())])))
      if (!built.ok) throw new Error(built.problem)
      return save(id, built.server)
    },

    async signIn(id, values) {
      const stored = await readStore()
      const spec = connectorSpec(id)
      // Signing in again keeps the server it signed in to (Amplitude's EU one, say) unless a region is picked.
      const previous = stored[id]?.signedIn ? open(stored[id]) : undefined
      const previousUrl = previous && 'url' in previous ? previous.url : undefined
      const url = spec ? (values.region ? signInUrl(spec, values.region) : (previousUrl ?? signInUrl(spec))) : previousUrl
      if (!url) throw new Error('That connector doesn’t sign in.')
      try {
        await signInTo(id, url)
      } catch (error) {
        if (error instanceof SignInCancelled) return status()
        throw error
      }
      return save(id, { type: 'http', url, headers: {} }, { custom: stored[id]?.custom, signedIn: true })
    },

    async cancelSignIn(id) {
      cancelSignIn(id)
    },

    async add(input) {
      const stored = await readStore()
      const built = customServer(input, Object.keys(stored))
      if (!built.ok) throw new Error(built.problem)
      // A URL with nothing to send that asks for a sign-in gets one, like the catalog's.
      if ('url' in built.server && !Object.keys(built.server.headers).length && (await wantsSignIn(built.server.url))) {
        await signInTo(built.connector.id, built.server.url)
        return save(built.connector.id, built.server, { custom: built.connector, signedIn: true })
      }
      return save(built.connector.id, built.server, { custom: built.connector })
    },

    turnOff: remove,

    async check(id) {
      await check(id)
      return status()
    },

    async setProjects(id, projects) {
      const stored = await readStore()
      if (stored[id]) await store.write({ ...stored, [id]: { ...stored[id], projects } })
      return status()
    },

    async refreshClaudeAi() {
      void refreshClaudeAi(claudePath())
      return status()
    },

    async setClaudeAiProjects(name, projects) {
      await setClaudeAiProjects(name, projects)
      return status()
    },
  }
}

export type ConnectorScope = 'task' | 'delegate'

/** What a run gets from the user's connectors. */
export interface RunConnectors {
  /** Scop's own connectors, by server name. Signed-in ones point at the local proxy. */
  servers: Record<string, McpServer>
  /** The claude.ai connectors to load (Claude Code only). */
  claudeAi: ClaudeAiPick
  /** Ends the run's access through the proxy. */
  release(): void
}

const signInOrThrow = (error: unknown): undefined => {
  if (error instanceof SignInNeeded) return undefined
  throw error
}

/** Marks a signed-in connector as needing the user, once the service turned down a fresh token. */
export async function markSignedOut(id: string): Promise<void> {
  const stored = await readStore()
  if (stored[id]) await store.write({ ...stored, [id]: { ...stored[id], tools: undefined, problem: 'The sign-in ran out. Sign in again.' } })
}

/**
 * The connectors a run in this project gets: those its project uses. The Delegate gets only the
 * ones that read and file things, and every claude.ai one the project uses (all of them do).
 */
export async function runConnectors(scope: ConnectorScope, projectId: string | undefined): Promise<RunConnectors> {
  const servers: Record<string, McpServer> = {}
  const signedIn: Record<string, ProxyTarget> = {}
  for (const [id, entry] of await runEntries(scope, projectId)) {
    try {
      const server = open(entry)
      if (entry.signedIn && 'url' in server) signedIn[id] = { url: server.url, token: (force) => accessToken(id, force).catch(signInOrThrow), rejected: () => void markSignedOut(id) }
      else servers[id] = server
    } catch {
      // The keychain entry is gone: the connector shows its problem on the next check.
    }
  }
  const proxy = await openProxy(signedIn)
  for (const [id, url] of Object.entries(proxy.urls)) servers[id] = { type: 'http', url, headers: {} }
  return { servers, claudeAi: await claudeAiPick(projectId).catch(() => ({ use: [], all: [] })), release: proxy.close }
}

/** The connectors of the user's own that a run in this project gets, before they're opened. */
async function runEntries(scope: ConnectorScope, projectId: string | undefined): Promise<[string, StoredConnector][]> {
  return Object.entries(await readStore().catch(() => ({}) as Stored)).filter(([id, entry]) => {
    if (!usedIn(projectsOf(entry), projectId)) return false
    const forDelegate = entry.custom ? entry.custom.delegate : (connectorSpec(id)?.delegate ?? false)
    if (scope === 'delegate' && !forDelegate) return false
    return !!entry.custom || !!connectorSpec(id) // Not one from a newer Scop's catalog.
  })
}

/**
 * Which connectors a task run in this project would get now, by name, without opening any: to tell
 * whether a live run's set is out of date. `keepAll` is a project that keeps every add-on, whose runs
 * load all of the account's claude.ai connectors.
 */
export async function runConnectorNames(projectId: string | undefined, keepAll: boolean): Promise<{ servers: string[]; claudeAi: string[] }> {
  const [entries, pick] = await Promise.all([runEntries('task', projectId), claudeAiPick(projectId).catch((): ClaudeAiPick => ({ use: [], all: [] }))])
  return { servers: entries.map(([id]) => id), claudeAi: keepAll ? pick.all : pick.use }
}

/**
 * Connector servers for one run as a file for Claude Code's --mcp-config, so tokens stay out of the
 * process list. Only the user can read it, and `remove` deletes it when the run ends.
 */
export async function writeRunConfig(runId: string, servers: Record<string, McpServer>): Promise<{ path?: string; remove(): void }> {
  if (!Object.keys(servers).length) return { remove: () => undefined }
  const dir = userDataPath('run-connectors')
  await mkdir(dir, { recursive: true, mode: 0o700 })
  const path = join(dir, `${safeSegment(runId)}.json`)
  await writeFile(path, JSON.stringify({ mcpServers: servers }), { mode: 0o600 })
  return { path, remove: () => void rm(path, { force: true }).catch(() => undefined) }
}

/** Run files a crash left behind. */
export function clearRunConfigs(): Promise<void> {
  return rm(userDataPath('run-connectors'), { recursive: true, force: true }).catch(() => undefined)
}

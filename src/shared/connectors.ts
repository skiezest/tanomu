/**
 * Connectors: MCP servers Scop hands to the task agents (Claude Code and Codex) of the projects
 * that use them and, for the ones that only read and file things, to the Delegate. Three kinds:
 *
 * - **claude.ai connectors**: the ones the user already signed into on claude.ai (Slack, Notion,
 *   Amplitude…). Claude Code reaches them through Anthropic's proxy, so there is no second sign-in.
 *   A run loads only the ones its project uses: the rest are denied by name (see claudeAiRunSettings).
 * - **The catalog** below: a remote server signs in through the service's own page (OAuth) and Scop
 *   keeps and refreshes the tokens; local servers need nothing, or a token where the service has no
 *   sign-in.
 * - **The user's own servers**: a command or a URL.
 *
 * Nothing loads into every run: each connector names the projects whose runs get it.
 */

/** A server as Claude Code's --mcp-config takes it. */
export type McpServer =
  | { command: string; args: string[]; env: Record<string, string> }
  | { type: 'http'; url: string; headers: Record<string, string> }

export type ConnectorGroup = 'ios' | 'plan' | 'code' | 'design'

export const CONNECTOR_GROUPS: { id: ConnectorGroup; title: string }[] = [
  { id: 'ios', title: 'iOS' },
  { id: 'plan', title: 'Planning and docs' },
  { id: 'code', title: 'Code' },
  { id: 'design', title: 'Design and 3D' },
]

export interface ConnectorField {
  key: string
  label: string
  placeholder: string
  /** Shown as dots while typing. Every value is kept in the keychain either way. */
  secret?: boolean
  optional?: boolean
}

export interface ConnectorSpec {
  id: string
  name: string
  group: ConnectorGroup
  /** What agents can do with it, in a sentence. */
  summary: string
  /** What has to be true on this Mac for it to work ("Figma's desktop app, open"). */
  needs?: string
  fields: ConnectorField[]
  /**
   * A remote server that signs in through the service's own page (OAuth), so there is nothing to
   * paste. Regions, when the service has one server per data centre (Amplitude's EU one).
   */
  signIn?: { url: string; regions?: { id: string; label: string; url: string }[] }
  /**
   * Only reachable through the user's claude.ai account, by this name there: the service lets only
   * approved apps sign in (Slack), so Scop can't sign in itself.
   */
  claudeAi?: string
  help?: { label: string; url: string }
  /** Also given to the Delegate. Off for servers that build, run or drive apps: that work belongs in a task. */
  delegate: boolean
  server(values: Record<string, string>): McpServer
}

const npx = (pkg: string, args: string[] = [], env: Record<string, string> = {}): McpServer => ({ command: 'npx', args: ['-y', pkg, ...args], env })
const http = (url: string, headers: Record<string, string> = {}): McpServer => ({ type: 'http', url, headers })
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` })
/** A server that signs in: nothing to fill in, and its URL is the server (see signInUrl for regions). */
const signedIn = (url: string, regions?: { id: string; label: string; url: string }[]) => ({
  fields: [],
  signIn: { url, regions },
  server: () => http(url),
})

export const CONNECTORS: ConnectorSpec[] = [
  {
    id: 'xcode',
    name: 'Xcode',
    group: 'ios',
    summary: 'Agents build, run tests, read build errors and render previews in the Xcode project you have open.',
    needs: 'Xcode 26.3 or later, open, with Xcode Tools turned on in Settings › Intelligence.',
    fields: [],
    help: { label: 'How to turn it on', url: 'https://developer.apple.com/documentation/xcode/giving-agentic-coding-tools-access-to-xcode' },
    delegate: false,
    server: () => ({ command: 'xcrun', args: ['mcpbridge'], env: {} }),
  },
  {
    id: 'xcodebuild',
    name: 'XcodeBuildMCP',
    group: 'ios',
    summary: 'Builds, tests, simulators, devices and UI automation from the command line, without Xcode open.',
    needs: 'Node and Xcode’s command line tools.',
    fields: [],
    help: { label: 'About', url: 'https://xcodebuildmcp.com' },
    delegate: false,
    server: () => npx('xcodebuildmcp@latest', ['mcp']),
  },
  {
    id: 'app-store-connect',
    name: 'App Store Connect',
    group: 'ios',
    summary: 'TestFlight builds, beta testers and groups, bundle IDs, devices and sales reports.',
    needs: 'Node, and an App Store Connect API key (a .p8 file).',
    fields: [
      { key: 'keyId', label: 'Key ID', placeholder: 'ABC123DEFG' },
      { key: 'issuerId', label: 'Issuer ID', placeholder: '69a6de70-…' },
      { key: 'p8Path', label: 'Path to the .p8 key', placeholder: '~/keys/AuthKey_ABC123DEFG.p8' },
    ],
    help: { label: 'Create an API key', url: 'https://appstoreconnect.apple.com/access/integrations/api' },
    delegate: true,
    server: (v) =>
      npx('appstore-connect-mcp-server', [], {
        APP_STORE_CONNECT_KEY_ID: v.keyId,
        APP_STORE_CONNECT_ISSUER_ID: v.issuerId,
        APP_STORE_CONNECT_P8_PATH: v.p8Path,
      }),
  },
  {
    id: 'linear',
    name: 'Linear',
    group: 'plan',
    summary: 'Search, import, create and update issues, comments, projects and cycles.',
    ...signedIn('https://mcp.linear.app/mcp'),
    help: { label: 'About', url: 'https://linear.app/docs/mcp' },
    delegate: true,
  },
  {
    id: 'notion',
    name: 'Notion',
    group: 'plan',
    summary: 'Search and read pages and databases, and write pages back.',
    ...signedIn('https://mcp.notion.com/mcp'),
    help: { label: 'About', url: 'https://developers.notion.com/docs/mcp' },
    delegate: true,
  },
  {
    id: 'slack',
    name: 'Slack',
    group: 'plan',
    summary: 'Read channels and threads, search messages, and post where a task is discussed.',
    fields: [],
    claudeAi: 'Slack',
    help: { label: 'Connect it on claude.ai', url: 'https://claude.ai/customize/connectors' },
    delegate: true,
    server: () => http('https://mcp.slack.com/mcp'),
  },
  {
    id: 'atlassian',
    name: 'Jira and Confluence',
    group: 'plan',
    summary: 'Search, create and update Jira issues, and read and write Confluence pages.',
    ...signedIn('https://mcp.atlassian.com/v1/mcp'),
    help: { label: 'About', url: 'https://support.atlassian.com/rovo/docs/getting-started-with-the-atlassian-remote-mcp-server/' },
    delegate: true,
  },
  {
    id: 'amplitude',
    name: 'Amplitude',
    group: 'plan',
    summary: 'Charts, dashboards, events and experiments, so a task can check what users actually do.',
    ...signedIn('https://mcp.amplitude.com/mcp', [
      { id: 'us', label: 'US', url: 'https://mcp.amplitude.com/mcp' },
      { id: 'eu', label: 'EU', url: 'https://mcp.eu.amplitude.com/mcp' },
    ]),
    help: { label: 'About', url: 'https://amplitude.com/docs/analytics/amplitude-mcp' },
    delegate: true,
  },
  {
    id: 'github',
    name: 'GitHub',
    group: 'code',
    summary: 'Issues, pull requests, reviews, Actions runs and code search across your repositories.',
    fields: [{ key: 'token', label: 'Personal access token', placeholder: 'github_pat_…', secret: true }],
    help: { label: 'Create a token', url: 'https://github.com/settings/personal-access-tokens' },
    delegate: true,
    server: (v) => http('https://api.githubcopilot.com/mcp/', bearer(v.token)),
  },
  {
    id: 'sentry',
    name: 'Sentry',
    group: 'code',
    summary: 'Crashes and errors with their stack traces, releases and traces, so a bug task starts from the real failure.',
    ...signedIn('https://mcp.sentry.dev/mcp'),
    help: { label: 'About', url: 'https://docs.sentry.io/product/sentry-mcp/' },
    delegate: true,
  },
  {
    id: 'vercel',
    name: 'Vercel',
    group: 'code',
    summary: 'Deployments, their build logs and runtime errors, projects and domains.',
    ...signedIn('https://mcp.vercel.com'),
    help: { label: 'About', url: 'https://vercel.com/docs/mcp/vercel-mcp' },
    delegate: true,
  },
  {
    id: 'context7',
    name: 'Context7',
    group: 'code',
    summary: 'Current documentation and examples for the libraries a task uses, instead of what the model remembers.',
    fields: [{ key: 'token', label: 'API key', placeholder: 'Optional, for higher limits', secret: true, optional: true }],
    help: { label: 'About', url: 'https://context7.com' },
    delegate: true,
    server: (v) => http('https://mcp.context7.com/mcp', v.token ? { CONTEXT7_API_KEY: v.token } : {}),
  },
  {
    id: 'figma',
    name: 'Figma',
    group: 'design',
    summary: 'Reads the frame you have selected: layout, styles, variables and a screenshot, to build it as designed.',
    needs: 'Figma’s desktop app, open, with the MCP server turned on in Dev Mode.',
    fields: [],
    help: { label: 'How to turn it on', url: 'https://help.figma.com/hc/en-us/articles/32132100833559' },
    delegate: true,
    server: () => http('http://127.0.0.1:3845/mcp'),
  },
  {
    id: 'blender',
    name: 'Blender',
    group: 'design',
    summary: 'Agents model, texture and arrange scenes in the Blender file you have open, for game and 3D assets.',
    needs: 'uv, and the Blender MCP add-on running in Blender.',
    fields: [],
    help: { label: 'Install the add-on', url: 'https://github.com/ahujasid/blender-mcp' },
    delegate: false,
    server: () => ({ command: 'uvx', args: ['blender-mcp'], env: {} }),
  },
]

export const connectorSpec = (id: string): ConnectorSpec | undefined => CONNECTORS.find((spec) => spec.id === id)

/** The server a catalog connector signs in to, in the region picked (the first one's otherwise). */
export function signInUrl(spec: ConnectorSpec, region?: string): string | undefined {
  if (!spec.signIn) return undefined
  return spec.signIn.regions?.find((entry) => entry.id === region)?.url ?? spec.signIn.url
}

/** The catalog server for these values, or what's missing. Values are trimmed; a leading "~/" is left for main to expand. */
export function catalogServer(spec: ConnectorSpec, values: Record<string, string>): { ok: true; server: McpServer; values: Record<string, string> } | { ok: false; problem: string } {
  const clean: Record<string, string> = {}
  for (const field of spec.fields) {
    const value = (values[field.key] ?? '').trim()
    if (!value && !field.optional) return { ok: false, problem: `Add the ${field.label.toLowerCase()} first.` }
    clean[field.key] = value
  }
  return { ok: true, server: spec.server(clean), values: clean }
}

/* The user's own servers. */

export interface CustomConnectorInput {
  name: string
  /** A command line ("npx -y some-mcp --flag") or an http(s) URL. */
  target: string
  /** One per line: KEY=value for a command's environment, "Header: value" for a URL. */
  secrets: string
  delegate: boolean
}

/** What the renderer may know about a custom server: never its environment or headers. */
export interface CustomConnector {
  id: string
  name: string
  /** "npx -y some-mcp" or the URL's host. */
  target: string
  delegate: boolean
}

/** Names Scop's own server and the catalog already use. */
const RESERVED = new Set(['scop', 'tanomu', ...CONNECTORS.map((spec) => spec.id)])

/** A server name Claude Code and Codex both accept: letters, digits, dashes. */
export function connectorId(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
}

/** Splits a command line the way a shell would for plain words and quotes. No expansion of any kind. */
export function splitCommand(line: string): string[] {
  const words: string[] = []
  let word = ''
  let quote: string | undefined
  let open = false
  for (let i = 0; i < line.length; i++) {
    const char = line[i]
    if (quote) {
      if (char === quote) quote = undefined
      else if (char === '\\' && quote === '"' && i + 1 < line.length) word += line[++i]
      else word += char
    } else if (char === '"' || char === "'") {
      quote = char
      open = true
    } else if (char === '\\' && i + 1 < line.length) {
      word += line[++i]
      open = true
    } else if (/\s/.test(char)) {
      if (open || word) words.push(word)
      word = ''
      open = false
    } else {
      word += char
    }
  }
  if (open || word) words.push(word)
  return words
}

function parsePairs(text: string, separator: '=' | ':'): { ok: true; pairs: Record<string, string> } | { ok: false; problem: string } {
  const pairs: Record<string, string> = {}
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    if (!line) continue
    const at = line.indexOf(separator)
    const key = line.slice(0, at).trim()
    if (at < 1 || !/^[A-Za-z0-9_-]+$/.test(key)) {
      return { ok: false, problem: separator === '=' ? `"${clip(line)}" isn’t KEY=value.` : `"${clip(line)}" isn’t Header: value.` }
    }
    pairs[key] = line.slice(at + 1).trim()
  }
  return { ok: true, pairs }
}

const clip = (text: string) => (text.length > 24 ? `${text.slice(0, 24)}…` : text)

export function customServer(input: CustomConnectorInput, taken: readonly string[] = []): { ok: true; connector: CustomConnector; server: McpServer } | { ok: false; problem: string } {
  const name = input.name.trim()
  const id = connectorId(name)
  if (!id) return { ok: false, problem: 'Give the server a name.' }
  if (RESERVED.has(id) || taken.includes(id)) return { ok: false, problem: `There’s already a connector called ${name}.` }
  const target = input.target.trim()
  if (!target) return { ok: false, problem: 'Add the command that starts the server, or its URL.' }

  if (/^https?:\/\//i.test(target)) {
    if (!URL.canParse(target)) return { ok: false, problem: 'That URL isn’t valid.' }
    const headers = parsePairs(input.secrets, ':')
    if (!headers.ok) return headers
    return { ok: true, connector: { id, name, target: new URL(target).host, delegate: input.delegate }, server: http(target, headers.pairs) }
  }

  const [command, ...args] = splitCommand(target)
  if (!command) return { ok: false, problem: 'Add the command that starts the server, or its URL.' }
  const env = parsePairs(input.secrets, '=')
  if (!env.ok) return env
  return { ok: true, connector: { id, name, target, delegate: input.delegate }, server: { command, args, env: env.pairs } }
}

/* Which runs get a connector. */

/** The projects whose runs load a connector: every one, or those listed (none: it loads nowhere). */
export type ConnectorProjects = 'all' | string[]

export const usedIn = (projects: ConnectorProjects | undefined, projectId: string | undefined): boolean =>
  projects === 'all' || (!!projectId && !!projects?.includes(projectId))

/** "All projects", "Scop", "Scop and Opal", "3 projects" or "No projects". */
export function projectsLine(projects: ConnectorProjects | undefined, names: Record<string, string>): string {
  if (projects === 'all') return 'All projects'
  const known = (projects ?? []).filter((id) => id in names)
  if (!known.length) return 'No projects'
  if (known.length === 1) return names[known[0]]
  if (known.length === 2) return `${names[known[0]]} and ${names[known[1]]}`
  return `${known.length} projects`
}

/** Picking a project in the menu: "all" switches between every project and none; a project joins or leaves the list. */
export function toggleProject(projects: ConnectorProjects | undefined, pick: string, all: readonly string[]): ConnectorProjects {
  if (pick === 'all') return projects === 'all' ? [] : 'all'
  const current = projects === 'all' ? [...all] : (projects ?? []).filter((id) => all.includes(id))
  const next = current.includes(pick) ? current.filter((id) => id !== pick) : [...current, pick]
  return next.length === all.length && all.length > 1 ? 'all' : next
}

/* What the UI sees. */

export interface ConnectorState {
  on: boolean
  /** How many tools the server offered when Scop last started it. */
  tools?: number
  /** Why the last start failed, in a sentence. */
  problem?: string
  /** Signed in through the service's page: Scop holds tokens it refreshes on its own. */
  signedIn?: boolean
  /** The projects whose runs get it. */
  projects: ConnectorProjects
}

/** A connector the user signed into on claude.ai, as Claude Code lists it. */
export interface ClaudeAiConnector {
  /** As claude.ai names it: "Slack", "Claude Docs". */
  name: string
  url: string
  /** Whether Claude Code reached it the last time Scop looked. */
  health: 'connected' | 'needs-auth' | 'failed'
  projects: ConnectorProjects
}

export interface ClaudeAiStatus {
  connectors: ClaudeAiConnector[]
  /** When Scop last asked Claude Code for the list. Missing: never. */
  checkedAt?: string
  checking?: boolean
  /** Why the list couldn't be read ("Sign in to Claude first"). */
  problem?: string
}

export interface ConnectorsStatus {
  /** By catalog or custom id. Missing means off. */
  states: Record<string, ConnectorState>
  custom: CustomConnector[]
  claudeAi: ClaudeAiStatus
}

export const EMPTY_CONNECTORS: ConnectorsStatus = { states: {}, custom: [], claudeAi: { connectors: [] } }

/* The Connected list: every connector the user has, whatever it came from. */

/** ok: it starts. signed-out: its sign-in ended, so signing in again fixes it. failed: it didn't start (Figma closed, say). */
export type ConnectorHealth = 'ok' | 'signed-out' | 'failed'

/** Where a connector comes from: the user's claude.ai account, Tanomu's catalog, or a server the user added. */
export type ConnectedKind = 'claude-ai' | 'catalog' | 'custom'

export interface ConnectedEntry {
  /** Unique across kinds: the catalog or custom id, or "claude.ai Slack". */
  key: string
  kind: ConnectedKind
  /** The catalog or custom id, or the claude.ai name. */
  id: string
  name: string
  health: ConnectorHealth
  /** Why it didn't start, in a sentence. */
  problem?: string
  tools?: number
  projects: ConnectorProjects
}

/** A server that turned a token down asks to "sign in again" (main's startProblem); anything else failed to start. */
export function connectorHealth(state: Pick<ConnectorState, 'problem'>): ConnectorHealth {
  if (!state.problem) return 'ok'
  return /sign in again/i.test(state.problem) ? 'signed-out' : 'failed'
}

const KIND_ORDER: ConnectedKind[] = ['catalog', 'claude-ai', 'custom']

/**
 * Every connector the user has, by name, so a row stays put when its health changes. Linear signed in here sorts
 * before claude.ai's Linear. A custom server whose state is gone (turned off elsewhere) isn't listed.
 */
export function connectedEntries(status: ConnectorsStatus): ConnectedEntry[] {
  const entries: ConnectedEntry[] = []
  for (const spec of CONNECTORS) {
    const state = status.states[spec.id]
    if (state?.on) entries.push({ key: spec.id, kind: 'catalog', id: spec.id, name: spec.name, health: connectorHealth(state), problem: state.problem, tools: state.tools, projects: state.projects })
  }
  for (const connector of status.claudeAi.connectors) {
    const health: ConnectorHealth = connector.health === 'connected' ? 'ok' : connector.health === 'needs-auth' ? 'signed-out' : 'failed'
    entries.push({ key: claudeAiServerName(connector.name), kind: 'claude-ai', id: connector.name, name: connector.name, health, projects: connector.projects })
  }
  for (const custom of status.custom) {
    const state = status.states[custom.id]
    if (state) entries.push({ key: custom.id, kind: 'custom', id: custom.id, name: custom.name, health: connectorHealth(state), problem: state.problem, tools: state.tools, projects: state.projects })
  }
  return entries.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) || KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind))
}

/** Catalog connectors the user can still add, in their groups: off, and not one only claude.ai reaches that the account already has. */
export function availableConnectors(status: ConnectorsStatus): ConnectorSpec[] {
  return CONNECTORS.filter((spec) => !status.states[spec.id]?.on && !(spec.claudeAi && claudeAiMatch(spec, status.claudeAi.connectors)))
}

/** Where the user connects more claude.ai connectors: Anthropic's directory. */
export const CLAUDE_AI_DIRECTORY = 'https://claude.ai/customize/connectors'

/* claude.ai connectors in a run. */

/** The server name Claude Code gives a claude.ai connector ("claude.ai Slack"), which deniedMcpServers matches verbatim. */
export const claudeAiServerName = (name: string) => `claude.ai ${name}`

/** The server part of its tool names ("claude_ai_Slack" in mcp__claude_ai_Slack__search), for --allowedTools. */
export const claudeAiToolServer = (name: string) => claudeAiServerName(name).replace(/[^a-zA-Z0-9_-]/g, '_')

/** The claude.ai connectors a run gets (`use`) out of all the account has (`all`). */
export interface ClaudeAiPick {
  use: string[]
  all: string[]
}

/**
 * Claude Code --settings for a run's claude.ai connectors. With none to use they stay off entirely,
 * as SCP-46 had it (not even the list is fetched). Otherwise the account's list is fetched and every
 * connector the run doesn't use is denied by name, so only the used ones load their tools.
 */
export function claudeAiRunSettings(pick: ClaudeAiPick | undefined): Record<string, unknown> {
  const use = new Set(pick?.use ?? [])
  if (!use.size) return { disableClaudeAiConnectors: true }
  const deny = (pick?.all ?? []).filter((name) => !use.has(name))
  return deny.length ? { deniedMcpServers: deny.map((name) => ({ serverName: claudeAiServerName(name) })) } : {}
}

/** The claude.ai connectors in `claude mcp list`'s output ("claude.ai Slack: https://mcp.slack.com/mcp - ✔ Connected"). */
export function parseClaudeAiList(output: string): Omit<ClaudeAiConnector, 'projects'>[] {
  const found: Omit<ClaudeAiConnector, 'projects'>[] = []
  for (const line of output.split('\n')) {
    const match = /^claude\.ai (.+?): (\S+) - (.+)$/.exec(line.trim())
    if (!match) continue
    const state = match[3]
    const health = /connected/i.test(state) && !/fail|not connected/i.test(state) ? 'connected' : /auth/i.test(state) ? 'needs-auth' : 'failed'
    if (!found.some((entry) => entry.name === match[1])) found.push({ name: match[1], url: match[2], health })
  }
  return found
}

/** The claude.ai connector that is the same service as a catalog entry (Linear and "claude.ai Linear"), by host or name. */
export function claudeAiMatch(spec: ConnectorSpec, connectors: readonly Pick<ClaudeAiConnector, 'name' | 'url'>[]): string | undefined {
  const urls = spec.signIn ? [spec.signIn.url, ...(spec.signIn.regions ?? []).map((region) => region.url)] : []
  const hosts = new Set(urls.map((url) => new URL(url).host))
  const name = (spec.claudeAi ?? spec.name).toLowerCase()
  return connectors.find((entry) => entry.name.toLowerCase() === name || (URL.canParse(entry.url) && hosts.has(new URL(entry.url).host)))?.name
}

/** The catalog entry for a claude.ai connector, when Tanomu knows the service, to say what it does. */
export const catalogFor = (connector: Pick<ClaudeAiConnector, 'name' | 'url'>): ConnectorSpec | undefined => CONNECTORS.find((spec) => claudeAiMatch(spec, [connector]))

/** What a connected connector does, in a sentence: the catalog's summary, or where a claude.ai or custom one comes from. */
export function entrySummary(entry: ConnectedEntry, status: ConnectorsStatus): string {
  if (entry.kind === 'catalog') return connectorSpec(entry.id)?.summary ?? ''
  if (entry.kind === 'claude-ai') {
    const connector = status.claudeAi.connectors.find((c) => c.name === entry.id)
    return (connector && catalogFor(connector)?.summary) ?? 'Signed in on claude.ai, for Claude Code tasks and the Delegate.'
  }
  const custom = status.custom.find((c) => c.id === entry.id)
  return custom ? `${custom.target} · ${custom.delegate ? 'tasks and the Delegate' : 'tasks'}` : ''
}

/* Handing servers to the CLIs. */

/** Codex takes servers as `-c mcp_servers.<name>.<key>=<toml>` overrides, so nothing is written to ~/.codex/config.toml. */
export function codexServerArgs(servers: Record<string, McpServer>): string[] {
  const args: string[] = []
  for (const [name, server] of Object.entries(servers)) {
    const key = `mcp_servers.${name}`
    if ('command' in server) {
      args.push('-c', `${key}.command=${JSON.stringify(server.command)}`, '-c', `${key}.args=${JSON.stringify(server.args)}`)
      if (Object.keys(server.env).length) args.push('-c', `${key}.env=${tomlTable(server.env)}`)
    } else {
      args.push('-c', `${key}.url=${JSON.stringify(server.url)}`)
      if (Object.keys(server.headers).length) args.push('-c', `${key}.http_headers=${tomlTable(server.headers)}`)
    }
  }
  return args
}

/** An inline TOML table. Keys are quoted, since header names carry dashes. */
const tomlTable = (values: Record<string, string>) =>
  `{ ${Object.entries(values).map(([key, value]) => `${JSON.stringify(key)} = ${JSON.stringify(value)}`).join(', ')} }`

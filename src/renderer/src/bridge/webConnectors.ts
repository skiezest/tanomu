import type { ScopBridge } from '@shared/bridge'
import { catalogServer, connectorSpec, customServer, signInUrl, type ClaudeAiConnector, type ConnectorsStatus } from '@shared/connectors'

/** Tool counts the browser build shows, so the page reads as it does on the desktop. No server is started. */
const TOOLS: Record<string, number> = { xcode: 20, xcodebuild: 59, 'app-store-connect': 31, linear: 23, notion: 14, slack: 12, atlassian: 25, amplitude: 18, github: 46, sentry: 16, vercel: 11, context7: 2, figma: 8, blender: 17 }

/** The claude.ai connectors of the account the browser build pretends to have. */
const CLAUDE_AI: ClaudeAiConnector[] = [
  { name: 'Slack', url: 'https://mcp.slack.com/mcp', health: 'connected', projects: [] },
  { name: 'Notion', url: 'https://mcp.notion.com/mcp', health: 'connected', projects: [] },
  { name: 'Amplitude', url: 'https://mcp.eu.amplitude.com/mcp', health: 'connected', projects: [] },
  { name: 'Linear', url: 'https://mcp.linear.app/mcp', health: 'connected', projects: [] },
  { name: 'Figma', url: 'https://mcp.figma.com/mcp', health: 'needs-auth', projects: [] },
]

/** Connectors in the browser build: kept in memory, with the same checks on what's typed as the desktop. */
export function createWebConnectors(): ScopBridge['connectors'] {
  let status: ConnectorsStatus = { states: {}, custom: [], claudeAi: { connectors: CLAUDE_AI, checkedAt: new Date().toISOString() } }
  const pause = (ms = 600) => new Promise((resolve) => setTimeout(resolve, ms))
  const cancelled = new Set<string>()
  /** Local servers whose app isn't running at first: Try again finds it open. */
  const closed = new Set(['figma'])
  const on = (id: string, extra: { tools?: number; signedIn?: boolean } = {}) => {
    // Figma's server lives in its desktop app, which the browser build pretends is closed: the error state, with its fix.
    const problem = closed.has(id) ? 'Nothing answered at 127.0.0.1:3845. Is the app open?' : undefined
    status = { ...status, states: { ...status.states, [id]: { on: true, tools: problem ? undefined : (TOOLS[id] ?? 12), problem, projects: status.states[id]?.projects ?? 'all', ...extra } } }
    return status
  }
  return {
    status: async () => status,
    async turnOn(id, values) {
      const spec = connectorSpec(id)
      const built = spec && catalogServer(spec, values)
      if (!built?.ok) throw new Error(built?.problem ?? 'Tanomu doesn’t know that connector.')
      await pause()
      return on(id)
    },
    async signIn(id, values) {
      const spec = connectorSpec(id)
      if (!spec || !signInUrl(spec, values.region)) throw new Error('That connector doesn’t sign in.')
      // Stands in for the service's sign-in page.
      cancelled.delete(id)
      await pause(1400)
      if (cancelled.delete(id)) return status
      return on(id, { signedIn: true })
    },
    async cancelSignIn(id) {
      cancelled.add(id)
    },
    async add(input) {
      const built = customServer(input, Object.keys(status.states))
      if (!built.ok) throw new Error(built.problem)
      await pause()
      status = { ...status, custom: [...status.custom, built.connector] }
      return on(built.connector.id)
    },
    async turnOff(id) {
      const states = { ...status.states }
      delete states[id]
      status = { ...status, states, custom: status.custom.filter((custom) => custom.id !== id) }
      return status
    },
    async check(id) {
      await pause()
      if (!closed.delete(id) || !status.states[id]) return status
      return on(id)
    },
    async setProjects(id, projects) {
      const state = status.states[id]
      if (state) status = { ...status, states: { ...status.states, [id]: { ...state, projects } } }
      return status
    },
    async refreshClaudeAi() {
      status = { ...status, claudeAi: { ...status.claudeAi, checking: true } }
      void pause(1200).then(() => (status = { ...status, claudeAi: { ...status.claudeAi, checking: false, checkedAt: new Date().toISOString() } }))
      return status
    },
    async setClaudeAiProjects(name, projects) {
      status = { ...status, claudeAi: { ...status.claudeAi, connectors: status.claudeAi.connectors.map((entry) => (entry.name === name ? { ...entry, projects } : entry)) } }
      return status
    },
  }
}

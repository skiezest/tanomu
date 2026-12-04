import { create } from 'zustand'
import type { ConnectorProjects, ConnectorsStatus, CustomConnectorInput } from '@shared/connectors'
import { bridge } from '@/bridge'
import { useScop } from '@/state/store'

interface ConnectorsUi {
  status?: ConnectorsStatus
  /** The Add a server form is open (the button, or ⌥⌘C from anywhere). */
  adding: boolean
  /** The connector that just came on: its row in Connected scrolls into view and lights up once. */
  arrived?: string
}

/** Which connectors are on, and whether each one starts. Tokens stay in main. */
export const useConnectors = create<ConnectorsUi>(() => ({ adding: false }))

const keep = (status: ConnectorsStatus) => {
  useConnectors.setState({ status })
  return status
}
/** Keeps the status and marks `key` as the one that just arrived in Connected. */
const arrive = (key: string) => (status: ConnectorsStatus) => {
  useConnectors.setState({ status, arrived: status.states[key]?.on ? key : undefined })
  return status
}

export const refreshConnectors = () => bridge.connectors.status().then(keep)
export const turnOnConnector = (id: string, values: Record<string, string> = {}) => bridge.connectors.turnOn(id, values).then(arrive(id))
export const addConnector = (input: CustomConnectorInput) =>
  bridge.connectors.add(input).then((status) => arrive(status.custom.find((custom) => custom.name === input.name.trim())?.id ?? '')(status))
export const turnOffConnector = (id: string) => bridge.connectors.turnOff(id).then(keep)
export const checkConnector = (id: string) => bridge.connectors.check(id).then(keep)
export const signInConnector = (id: string, values: { region?: string }) => bridge.connectors.signIn(id, values).then(arrive(id))
export const cancelSignIn = (id: string) => bridge.connectors.cancelSignIn(id)
export const setConnectorProjects = (id: string, projects: ConnectorProjects) => bridge.connectors.setProjects(id, projects).then(keep)
export const refreshClaudeAi = () => bridge.connectors.refreshClaudeAi().then(keep)
export const setClaudeAiProjects = (name: string, projects: ConnectorProjects) => bridge.connectors.setClaudeAiProjects(name, projects).then(keep)

export const settleArrival = () => useConnectors.setState({ arrived: undefined })

/** Add an MCP server from anywhere: ⌥⌘C. */
export const ADD_SERVER_BINDING = 'mod+alt+c'
/** Ask Claude Code again which connectors the claude.ai account has: ⌥⌘⇧C. */
export const REFRESH_CLAUDE_AI_BINDING = 'mod+alt+shift+c'

/** The id a connector's row carries on the Integrations page, to scroll to it. */
export const connectorRowId = (key: string) => `connector-${key.replace(/[^a-zA-Z0-9_-]/g, '-')}`

/** Opens Settings › Integrations and scrolls to `elementId` once the page has drawn it, giving up after about a second. */
export function openIntegrations(elementId?: string) {
  useScop.getState().navigate({ kind: 'settings', section: 'integrations' })
  if (!elementId) return
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  let frames = 60
  const scroll = () => {
    const element = document.getElementById(elementId)
    if (element) element.scrollIntoView({ block: 'center', behavior: still ? 'auto' : 'smooth' })
    else if (--frames > 0) requestAnimationFrame(scroll)
  }
  requestAnimationFrame(scroll)
}

export const ADD_SERVER_ANCHOR = 'connectors-add'

/** Opens Integrations with the Add a server form open, its first field focused. */
export function openAddServer() {
  useConnectors.setState({ adding: true })
  openIntegrations(ADD_SERVER_ANCHOR)
}

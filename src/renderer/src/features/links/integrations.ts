import { create } from 'zustand'
import type { IntegrationsStatus, LinkService } from '@shared/links'
import { bridge } from '@/bridge'
import { signInConnector } from '@/features/connectors/connectors'

interface IntegrationsState {
  status?: IntegrationsStatus
  /** Goes up whenever a service is connected, so links waiting on it try again. */
  version: number
}

/** Which of Linear, Slack and Notion can be read on this machine. Tokens themselves stay in main. */
export const useIntegrations = create<IntegrationsState>(() => ({ version: 0 }))

export async function refreshIntegrations(): Promise<IntegrationsStatus> {
  const status = await bridge.links.status()
  useIntegrations.setState({ status })
  return status
}

export async function connectIntegration(service: LinkService, token: string): Promise<void> {
  const status = await bridge.links.connect(service, token)
  useIntegrations.setState((s) => ({ status, version: s.version + 1 }))
}

export async function disconnectIntegration(service: LinkService): Promise<void> {
  const status = await bridge.links.disconnect(service)
  useIntegrations.setState({ status })
}

/**
 * Notion reads with the Notion connector's sign-in: Notion's own page in the browser, shared with
 * agents. Links waiting on it try again once it's done (a cancelled sign-in changes nothing).
 */
export async function signInToNotion(): Promise<void> {
  await signInConnector('notion', {})
  const status = await bridge.links.status()
  useIntegrations.setState((s) => ({ status, version: status.notion.connected ? s.version + 1 : s.version }))
}

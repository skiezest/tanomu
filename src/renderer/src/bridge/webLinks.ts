import type { ScopBridge } from '@shared/bridge'
import { NOT_CONNECTED, parseLink, type IntegrationsStatus } from '@shared/links'
import type { Attachment } from '@shared/types'
import { newId, now } from '@/state/ids'

/**
 * Pasted links in the browser build. Linear and Slack need the desktop app; a Notion link reads as
 * it would once signed in to the (pretend) Notion connector, so its chip and sign-in can be tried.
 */
export function createWebLinks(connectors: ScopBridge['connectors']): ScopBridge['links'] {
  const notionSignedIn = async () => !!(await connectors.status()).states.notion?.signedIn
  const status = async (): Promise<IntegrationsStatus> => ({ linear: { connected: false }, slack: { connected: false }, notion: { connected: await notionSignedIn() } })
  const desktopOnly = (what: string) => Promise.reject(new Error(`${what} needs the Tanomu desktop app.`))

  return {
    async resolve(url) {
      const ref = parseLink(url)
      if (ref?.service !== 'notion') return desktopOnly('Reading Linear and Slack links')
      if (!(await notionSignedIn())) throw new Error(`${NOT_CONNECTED}notion`)
      await new Promise((resolve) => setTimeout(resolve, 900))
      const title = ref.name ?? 'Launch plan'
      const text = `# ${title}\n\nNotion page: ${url}\n\n- In: Product › Roadmap\n- Status: In progress\n\nWhat ships in the first release, who owns each part, and the open questions.\n`
      const markdown: Attachment = { id: newId(), name: `${title}.md`, mime: 'text/markdown', size: text.length, url: URL.createObjectURL(new Blob([text], { type: 'text/markdown' })), kind: 'file', createdAt: now() }
      return { service: 'notion', url, title, text, attachments: [markdown] }
    },
    status,
    connect: () => desktopOnly('Connecting Linear and Slack'),
    disconnect: status,
  }
}

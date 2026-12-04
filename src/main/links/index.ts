import { writeFile } from 'node:fs/promises'
import { extname } from 'node:path'
import { net, safeStorage } from 'electron'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { NO_ACCESS, NOT_CONNECTED, SIGNED_OUT, parseLink, type IntegrationsStatus, type LinkPreview, type LinkService } from '@shared/links'
import type { Attachment } from '@shared/types'
import { markSignedOut } from '../connectors'
import { SignInNeeded, accessToken, hasSignIn } from '../connectors/oauth'
import { createAttachment } from '../files/attachments'
import type { AreaHandlers } from '../ipc-contract'
import { JsonFile } from '../json-file'
import { userDataPath } from '../paths'
import { fetchLinearIssue, linearAccount, linearImages, linearMarkdown, linearTitle, LinearError } from './linear'
import { NOTION_MCP, NotionError, fetchNotionPage, notionImages, notionMarkdown, type NotionClient } from './notion'
import { fetchSlackThread, slackAccount, slackImages, slackMarkdown, slackTitle, SlackError } from './slack'

/** Images copied in from one link, so a long thread of screenshots stays bounded. */
const MAX_IMAGES = 8
const MAX_IMAGE_BYTES = 10 * 1024 * 1024
/** How long Notion may take to answer for one page. */
const NOTION_TIMEOUT_MS = 60_000
/** Notion links read with the Notion connector's sign-in: one sign-in for agents and links. */
const NOTION_CONNECTOR = 'notion'

/** Tokens never reach the renderer: they're kept here, encrypted with the macOS keychain. */
interface StoredToken {
  token: string
  /** "safe" when encrypted with safeStorage (base64), "plain" where that isn't available. */
  encoding: 'safe' | 'plain'
  account: string
}

type Stored = Partial<Record<Exclude<LinkService, 'notion'>, StoredToken>>

const store = new JsonFile<Stored>(userDataPath('integrations.json'))
const fetcher = (url: string, init: RequestInit) => net.fetch(url, init)

async function readStore(): Promise<Stored> {
  return (await store.read()) ?? {}
}

async function tokenFor(service: Exclude<LinkService, 'notion'>): Promise<string> {
  const stored = (await readStore())[service]
  if (!stored) throw new Error(`${NOT_CONNECTED}${service}`)
  return stored.encoding === 'safe' ? safeStorage.decryptString(Buffer.from(stored.token, 'base64')) : stored.token
}

function seal(token: string): Pick<StoredToken, 'token' | 'encoding'> {
  return safeStorage.isEncryptionAvailable()
    ? { token: safeStorage.encryptString(token).toString('base64'), encoding: 'safe' }
    : { token, encoding: 'plain' }
}

async function status(): Promise<IntegrationsStatus> {
  const stored = await readStore()
  return {
    linear: { connected: Boolean(stored.linear), account: stored.linear?.account },
    slack: { connected: Boolean(stored.slack), account: stored.slack?.account },
    notion: { connected: await hasSignIn(NOTION_CONNECTOR).catch(() => false) },
  }
}

/** Downloads a file only the token can open into the attachment store. */
async function download(folder: string, url: string, name: string, headers: Record<string, string>): Promise<Attachment | undefined> {
  const response = await fetcher(url, { headers }).catch(() => undefined)
  if (!response?.ok) return undefined
  const mime = response.headers.get('content-type')?.split(';')[0] ?? 'application/octet-stream'
  if (!mime.startsWith('image/')) return undefined
  const data = Buffer.from(await response.arrayBuffer())
  if (data.byteLength > MAX_IMAGE_BYTES) return undefined
  const fileName = extname(name) ? name : `${name}.${mime.split('/')[1]?.replace('jpeg', 'jpg') ?? 'png'}`
  return createAttachment(folder, fileName, 'image', (path) => writeFile(path, data), mime)
}

function markdownAttachment(folder: string, title: string, text: string): Promise<Attachment> {
  const name = `${title.replace(/[\\/:*?"<>|#]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 70)}.md`
  return createAttachment(folder, name, 'file', (path) => writeFile(path, text, 'utf8'), 'text/markdown')
}

/** Saved files appear in markdown by their stored name ("<id>-<name>"), which is what sits next to the .md on disk. */
const storedName = (attachment: Attachment) => decodeURIComponent(attachment.url.slice(attachment.url.lastIndexOf('/') + 1))

async function resolveLinear(issue: string, url: string, folder: string): Promise<LinkPreview> {
  const token = await tokenFor('linear')
  const data = await fetchLinearIssue(fetcher, token, issue)
  const images: Attachment[] = []
  const local = new Map<string, string>()
  for (const [index, imageUrl] of linearImages(data).slice(0, MAX_IMAGES).entries()) {
    const image = await download(folder, imageUrl, `${data.identifier}-image-${index + 1}`, { Authorization: token })
    if (image) {
      images.push(image)
      local.set(imageUrl, storedName(image))
    }
  }
  const text = linearMarkdown(data, local)
  const title = linearTitle(data)
  return { service: 'linear', url, title, text, attachments: [await markdownAttachment(folder, title, text), ...images] }
}

async function resolveSlack(ref: Extract<ReturnType<typeof parseLink>, { service: 'slack' }>, folder: string): Promise<LinkPreview> {
  const token = await tokenFor('slack')
  const thread = await fetchSlackThread(fetcher, token, ref.channel, ref.ts, ref.threadTs)
  const images: Attachment[] = []
  const local = new Map<string, string>()
  for (const file of slackImages(thread).slice(0, MAX_IMAGES)) {
    const image = await download(folder, file.url_private!, file.name || file.id, { Authorization: `Bearer ${token}` })
    if (image) {
      images.push(image)
      local.set(file.id, storedName(image))
    }
  }
  const text = slackMarkdown(thread, ref.url, local)
  const title = slackTitle(thread)
  return { service: 'slack', url: ref.url, title, text, attachments: [await markdownAttachment(folder, `Slack ${title}`, text), ...images] }
}

/** An access token for Notion, or the reason there isn't one, in the words the chips read. */
async function notionToken(force: boolean): Promise<string> {
  try {
    return await accessToken(NOTION_CONNECTOR, force)
  } catch (error) {
    if (error instanceof SignInNeeded) throw new Error(`${(await hasSignIn(NOTION_CONNECTOR)) ? SIGNED_OUT : NOT_CONNECTED}notion`)
    throw error
  }
}

const isUnauthorized = (error: unknown) => (error as { code?: unknown } | undefined)?.code === 401 || /\b401\b|unauthori[sz]ed|invalid_token/i.test(error instanceof Error ? error.message : '')

/** One `notion-fetch` through Notion's hosted MCP server, with a fresh token. */
async function withNotion<T>(token: string, work: (client: NotionClient) => Promise<T>): Promise<T> {
  const client = new Client({ name: 'tanomu', version: '1.0.0' })
  const transport = new StreamableHTTPClientTransport(new URL(NOTION_MCP), { requestInit: { headers: { Authorization: `Bearer ${token}` } } })
  let timer: NodeJS.Timeout | undefined
  try {
    return await Promise.race([
      client.connect(transport).then(() =>
        work({
          fetchParams: async () => {
            const fetch = (await client.listTools()).tools.find((tool) => tool.name === 'notion-fetch')
            return Object.keys(fetch?.inputSchema.properties ?? {})
          },
          callTool: async (name, args) => (await client.callTool({ name, arguments: args }, undefined, { timeout: NOTION_TIMEOUT_MS })) as { content?: unknown; isError?: boolean },
        }),
      ),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Notion didn’t answer in time. Try again.')), NOTION_TIMEOUT_MS)
      }),
    ])
  } finally {
    clearTimeout(timer)
    await client.close().catch(() => undefined)
  }
}

async function resolveNotion(url: string, folder: string): Promise<LinkPreview> {
  const read = async (force: boolean) => withNotion(await notionToken(force), (client) => fetchNotionPage(client, url))
  const page = await read(false).catch(async (error: unknown) => {
    if (!isUnauthorized(error)) throw error
    // The token was turned down early: refresh once, and only then send the user to sign in.
    return read(true).catch(async (again: unknown) => {
      if (!isUnauthorized(again)) throw again
      await markSignedOut(NOTION_CONNECTOR)
      throw new Error(`${SIGNED_OUT}notion`)
    })
  })
  const images: Attachment[] = []
  const local = new Map<string, string>()
  for (const [index, imageUrl] of notionImages(page).slice(0, MAX_IMAGES).entries()) {
    // Notion's file links are signed for a few minutes; they never get the Notion token.
    const image = await download(folder, imageUrl, `${page.title.slice(0, 40)}-image-${index + 1}`, {})
    if (image) {
      images.push(image)
      local.set(imageUrl, storedName(image))
    }
  }
  const text = notionMarkdown(page, local)
  return { service: 'notion', url, title: page.title, text, attachments: [await markdownAttachment(folder, page.title, text), ...images] }
}

export const linksHandlers: AreaHandlers<'links'> = {
  async resolve(url, projectId) {
    const ref = parseLink(url)
    if (!ref) throw new Error('Tanomu reads Linear issue links, Slack message links and Notion page links.')
    try {
      if (ref.service === 'notion') return await resolveNotion(ref.url, projectId)
      return ref.service === 'linear' ? await resolveLinear(ref.issue, ref.url, projectId) : await resolveSlack(ref, projectId)
    } catch (error) {
      if (error instanceof NotionError && error.kind === 'access') throw new Error(`${NO_ACCESS}notion:${error.message}`)
      // A rejected token is as good as none: the chip offers to reconnect.
      if ((error instanceof LinearError || error instanceof SlackError) && error.auth) throw new Error(`${NOT_CONNECTED}${ref.service}`)
      throw error
    }
  },

  status,

  async connect(service, token) {
    if (service === 'notion') throw new Error('Notion signs in through its own page: use Sign in to Notion.')
    const trimmed = token.trim()
    if (!trimmed) throw new Error('Paste a token first.')
    const account = service === 'linear' ? await linearAccount(fetcher, trimmed) : await slackAccount(fetcher, trimmed)
    const stored = await readStore()
    await store.write({ ...stored, [service]: { ...seal(trimmed), account } })
    return status()
  },

  async disconnect(service) {
    if (service === 'notion') return status() // The Notion connector owns the sign-in: turning it off signs out.
    const stored = await readStore()
    delete stored[service]
    await store.write(stored)
    return status()
  },
}

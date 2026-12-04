import type { Attachment } from './types'

/**
 * Links to other tools (Linear issues, Slack messages, Notion pages) pasted into the Delegate.
 * Scop fetches what's behind each one with the user's own token and hands it to
 * the Delegate (and on to the task) as a markdown file, so agents get the whole
 * issue or thread, not just a URL they can't open.
 */

export type LinkService = 'linear' | 'slack' | 'notion'

export type LinkRef =
  | { service: 'linear'; url: string; workspace: string; issue: string }
  | { service: 'slack'; url: string; workspace: string; channel: string; ts: string; threadTs?: string }
  /** `page` is the page's id as a dashed UUID; `name` comes from the URL's slug ("Launch plan"), when it has one. */
  | { service: 'notion'; url: string; page: string; name?: string }

/** What a link turned into. `attachments[0]` is the markdown; any images follow. */
export interface LinkPreview {
  service: LinkService
  url: string
  /** "ENG-123 Fix crash on launch", "#ios-team · Dana: the paywall…" */
  title: string
  attachments: Attachment[]
  /** The markdown itself, for the Delegate's prompt. */
  text: string
}

export interface IntegrationStatus {
  connected: boolean
  /** "Dana at Opal" once connected. */
  account?: string
}

export type IntegrationsStatus = Record<LinkService, IntegrationStatus>

/** Thrown (as an Error message prefix) when the service has no token yet. */
export const NOT_CONNECTED = 'not-connected:'
/** Thrown (as a prefix, then the service) when the sign-in ran out and only signing in again helps. */
export const SIGNED_OUT = 'signed-out:'
/** Thrown (as a prefix, then the service and a sentence) when the sign-in works but can't open this page. */
export const NO_ACCESS = 'no-access:'

/** What a failed read needs, from the error main threw: the chip shows the button that fixes it. */
export type LinkFailure = { state: 'connect' } | { state: 'expired' } | { state: 'restricted'; error: string } | { state: 'error'; error: string }

export function linkFailure(message: string): LinkFailure {
  if (message.startsWith(NOT_CONNECTED)) return { state: 'connect' }
  if (message.startsWith(SIGNED_OUT)) return { state: 'expired' }
  // "no-access:<service>:<why>"
  if (message.startsWith(NO_ACCESS)) return { state: 'restricted', error: message.slice(message.indexOf(':', NO_ACCESS.length) + 1) }
  return { state: 'error', error: message }
}

const URL_PATTERN = /https?:\/\/[^\s<>()"'`]+/g

/** Linear, Slack and Notion links in a piece of text, in order, without duplicates. */
export function findLinks(text: string): LinkRef[] {
  const found = new Map<string, LinkRef>()
  for (const match of text.matchAll(URL_PATTERN)) {
    const ref = parseLink(match[0].replace(/[.,;:!?]+$/, ''))
    if (ref && !found.has(linkKey(ref))) found.set(linkKey(ref), ref)
  }
  return [...found.values()]
}

/** Identifies the thing a link points at, so two URLs for the same issue count once. */
export function linkKey(ref: LinkRef): string {
  if (ref.service === 'linear') return `linear:${ref.workspace}:${ref.issue}`
  if (ref.service === 'notion') return `notion:${ref.page}`
  return `slack:${ref.workspace}:${ref.channel}:${ref.ts}`
}

const NOTION_ID = /([0-9a-f]{32}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i
const NOTION_HOST = /(^|\.)(notion\.so|notion\.site|notion\.com)$/i

const dashed = (id: string) => {
  const hex = id.replace(/-/g, '').toLowerCase()
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

/**
 * A Notion page: notion.so/<workspace>/<Title>-<id>, notion.so/<id>, <site>.notion.site/<Title>-<id>.
 * A page opened over a database (`?p=<id>`) is that page, not the database.
 */
function parseNotion(url: URL, raw: string): LinkRef | undefined {
  if (!NOTION_HOST.test(url.hostname)) return undefined
  const peek = url.searchParams.get('p') ?? ''
  const last = url.pathname.split('/').filter(Boolean).pop() ?? ''
  const fromPath = NOTION_ID.exec(last)
  const id = /^[0-9a-f]{32}$/i.test(peek) ? peek : fromPath?.[1]
  if (!id) return undefined
  const slug = !peek && fromPath ? last.slice(0, fromPath.index).replace(/-+$/, '') : ''
  const name = decodeURIComponent(slug).replace(/-/g, ' ').trim()
  return { service: 'notion', url: raw, page: dashed(id), name: name || undefined }
}

export function parseLink(raw: string): LinkRef | undefined {
  if (!URL.canParse(raw)) return undefined
  const url = new URL(raw)
  const parts = url.pathname.split('/').filter(Boolean)
  // https://linear.app/<workspace>/issue/ENG-123/optional-slug
  if (url.hostname === 'linear.app' && parts[1] === 'issue' && /^[A-Za-z][A-Za-z0-9]*-\d+$/.test(parts[2] ?? '')) {
    return { service: 'linear', url: raw, workspace: parts[0], issue: parts[2].toUpperCase() }
  }
  // https://<workspace>.slack.com/archives/C0123/p1700000000123456?thread_ts=1700000000.000100
  const slack = /^([a-z0-9-]+)\.(?:enterprise\.)?slack\.com$/i.exec(url.hostname)
  if (slack && parts[0] === 'archives' && parts[1] && /^p\d{16}$/.test(parts[2] ?? '')) {
    const digits = parts[2].slice(1)
    const threadTs = url.searchParams.get('thread_ts') ?? undefined
    return {
      service: 'slack',
      url: raw,
      workspace: slack[1],
      channel: parts[1],
      ts: `${digits.slice(0, 10)}.${digits.slice(10)}`,
      threadTs: threadTs && /^\d+\.\d+$/.test(threadTs) ? threadTs : undefined,
    }
  }
  return parseNotion(url, raw)
}

/** A short label for a link before it's fetched: "ENG-123", "Slack · acme", "Launch plan". */
export function linkLabel(ref: LinkRef): string {
  if (ref.service === 'linear') return ref.issue
  if (ref.service === 'notion') return ref.name ? clipLabel(ref.name) : 'Notion page'
  return `Slack · ${ref.workspace}`
}

const clipLabel = (text: string) => (text.length > 40 ? `${text.slice(0, 39).trimEnd()}…` : text)

export const SERVICE_NAMES: Record<LinkService, string> = { linear: 'Linear', slack: 'Slack', notion: 'Notion' }

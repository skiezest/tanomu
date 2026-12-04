/**
 * Notion: reads one page through Notion's hosted MCP server (`notion-fetch`), signed in with the
 * Notion connector's sign-in, and writes it out as plain markdown. Notion answers in its own
 * flavour of markdown (XML-ish tags for callouts, columns, child pages, mentions); this turns that
 * into markdown any agent reads. Plain Node: the MCP client is injected so tests can stub it.
 */

export const NOTION_MCP = 'https://mcp.notion.com/mcp'

/** The two calls Scop needs from an MCP client. */
export interface NotionClient {
  /** The input properties `notion-fetch` takes, to pass `include_file_urls` only where it's known. */
  fetchParams(): Promise<string[]>
  callTool(name: string, args: Record<string, unknown>): Promise<{ content?: unknown; isError?: boolean }>
}

export interface NotionPage {
  title: string
  url: string
  /** Parent pages, outermost first. */
  path: string[]
  /** Database properties other than the title, in Notion's order. */
  properties: [string, string][]
  /** The page's content, already plain markdown. */
  body: string
}

export class NotionError extends Error {
  constructor(
    message: string,
    /** auth: only signing in again helps. access: the sign-in can't open this page. */
    readonly kind?: 'auth' | 'access',
  ) {
    super(message)
  }
}

const ACCESS_MESSAGE = 'Notion couldn’t open this page with your sign-in. It may be in another workspace, or not shared with you.'

/** Fetches a page and reads it. Notion's tool errors that mean "can't see it" become an access error. */
export async function fetchNotionPage(client: NotionClient, url: string): Promise<NotionPage> {
  const params = await client.fetchParams().catch((): string[] => [])
  const args: Record<string, unknown> = { id: url }
  if (params.includes('include_file_urls')) args.include_file_urls = true
  const result = await client.callTool('notion-fetch', args)
  const text = toolText(result.content)
  if (result.isError) {
    if (/object_not_found|not.found|could not find|no access|not shared|permission|restricted|unauthori[sz]ed|forbidden/i.test(text)) throw new NotionError(ACCESS_MESSAGE, 'access')
    throw new NotionError(clip(text) || 'Notion couldn’t read this page.')
  }
  if (!text.trim()) throw new NotionError(ACCESS_MESSAGE, 'access')
  return readNotionPage(text, url)
}

function toolText(content: unknown): string {
  if (!Array.isArray(content)) return ''
  return content
    .filter((part): part is { type: 'text'; text: string } => !!part && typeof part === 'object' && (part as { type?: unknown }).type === 'text' && typeof (part as { text?: unknown }).text === 'string')
    .map((part) => part.text)
    .join('\n')
}

/**
 * Reads what `notion-fetch` answered: JSON with `title`, `url` and `text`, or the text alone. The
 * text holds the page as `<page>` with `<ancestor-path>`, `<properties>` (JSON) and `<content>`.
 */
export function readNotionPage(answer: string, fallbackUrl: string): NotionPage {
  let title = ''
  let url = fallbackUrl
  let text = answer
  const json = parseJson(answer)
  if (json && typeof json.text === 'string') {
    text = json.text
    if (typeof json.title === 'string') title = json.title
    if (typeof json.url === 'string' && /^https:\/\//.test(json.url)) url = json.url
  }

  const path = [...(section(text, 'ancestor-path') ?? '').matchAll(/\btitle="([^"]*)"/g)].map((match) => unescape(match[1])).filter(Boolean)

  const properties: [string, string][] = []
  const props = parseJson(section(text, 'properties') ?? '')
  for (const [name, value] of Object.entries(props ?? {})) {
    const shown = propertyText(value)
    if (name.toLowerCase() === 'title') {
      if (!title && shown) title = inline(shown)
    } else if (shown) properties.push([name, inline(shown)])
  }

  let body = section(text, 'content')
  if (body === undefined) {
    // No <content>: the page is what's left once the wrapper and its other parts are gone.
    body = text
      .replace(/^[^<]*?(?=<page(?=[\s/>]))/s, '')
      .replace(/<(ancestor-path|properties)\b[^>]*>[\s\S]*?<\/\1>/g, '')
      .replace(/^\s*<page(?=[\s/>])[^>]*>\s*/, '')
      .replace(/\s*<\/page>\s*$/, '')
  }
  body = notionToMarkdown(body)
  if (!title) title = /^#\s+(.+)$/m.exec(body)?.[1]?.trim() ?? 'Notion page'
  return { title, url, path, properties, body }
}

function parseJson(text: string): Record<string, unknown> | undefined {
  try {
    const value = JSON.parse(text.trim()) as unknown
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined
  } catch {
    return undefined
  }
}

/** The inside of the first `<name …>…</name>` in the text. */
function section(text: string, name: string): string | undefined {
  const match = new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`).exec(text)
  return match ? match[1].replace(/^\n/, '').replace(/\n\s*$/, '') : undefined
}

function propertyText(value: unknown): string {
  if (value === null || value === undefined || value === '') return ''
  if (Array.isArray(value)) return value.map(propertyText).filter(Boolean).join(', ')
  if (typeof value === 'object') {
    const object = value as Record<string, unknown>
    for (const key of ['name', 'title', 'plain_text', 'start', 'url']) if (typeof object[key] === 'string') return object[key] as string
    return ''
  }
  return String(value)
}

/** Property values are short: one line, mentions made readable. */
const inline = (text: string) => notionToMarkdown(text).replace(/\s*\n\s*/g, ' ').trim()

const unescape = (text: string) =>
  text.replace(/&(quot|amp|lt|gt|#39|apos);/g, (_, entity: string) => ({ quot: '"', amp: '&', lt: '<', gt: '>', '#39': "'", apos: "'" })[entity] ?? '')

/** The attributes of a tag: `url="…" color="…"` as a map. */
function attributes(text: string): Record<string, string> {
  return Object.fromEntries([...text.matchAll(/([a-z-]+)="([^"]*)"/gi)].map((match) => [match[1].toLowerCase(), unescape(match[2])]))
}

const link = (label: string, url: string | undefined) => {
  const text = label.trim() || url || ''
  return url ? `[${text.replace(/[[\]]/g, '')}](${url})` : text
}

/** Notion-flavoured markdown as plain markdown. Anything not recognised is left as it is. */
export function notionToMarkdown(input: string): string {
  let text = input.replace(/\r\n/g, '\n')

  // Images: <image source="…">caption</image>, or self-closing.
  text = text.replace(/<image(?=[\s/>])([^>]*?)\/>/g, (_, attrs: string) => `![](${attributes(attrs).source ?? attributes(attrs).url ?? ''})`)
  text = text.replace(/<image(?=[\s/>])([^>]*)>([\s\S]*?)<\/image>/g, (_, attrs: string, caption: string) => `![${caption.trim()}](${attributes(attrs).source ?? attributes(attrs).url ?? ''})`)

  // Files, PDFs, audio, video, bookmarks and embeds: a link to the thing.
  const media = /<(file|pdf|audio|video|bookmark|embed)(?=[\s/>])([^>]*?)(?:\/>|>([\s\S]*?)<\/\1>)/g
  text = text.replace(media, (_, kind: string, attrs: string, caption = '') => {
    const a = attributes(attrs)
    const label = caption.trim() || a.name || a.title || (kind === 'bookmark' || kind === 'embed' ? '' : kind[0].toUpperCase() + kind.slice(1))
    return link(label, a.url ?? a.source ?? a.src)
  })

  // Child pages and databases.
  text = text.replace(/<(page|database|data-source)(?=[\s/>])([^>]*?)(?:\/>|>([\s\S]*?)<\/\1>)/g, (_, kind: string, attrs: string, title = '') => {
    const a = attributes(attrs)
    const label = title.trim() || a.title || (kind === 'page' ? 'Untitled page' : 'Untitled database')
    return `${link(label, a.url)}${kind === 'page' ? '' : ' (database)'}`
  })

  // Mentions: <mention url="user://…">Dana</mention>, <mention-page url="…"/>, <mention-date start="…"/>.
  text = text.replace(/<(mention(?:-[a-z-]+)?)(?=[\s/>])([^>]*?)(?:\/>|>([\s\S]*?)<\/\1>)/g, (_, tag: string, attrs: string, label = '') => {
    const a = attributes(attrs)
    const name = label.trim() || a.name || a.title || ''
    const url = a.url ?? a.href
    if (tag === 'mention-date' || a.start) return [a.start, a.end].filter(Boolean).join(' → ') || name
    if (tag === 'mention-user' || url?.startsWith('user://')) return name ? `@${name}` : '@someone'
    if (url && /^https?:\/\//.test(url)) return link(name, url)
    return name || url || ''
  })

  // Callouts become quotes, innermost first.
  const callout = /<callout\b([^>]*)>((?:(?!<callout\b)[\s\S])*?)<\/callout>/
  for (let match = callout.exec(text); match; match = callout.exec(text)) {
    const icon = attributes(match[1]).icon
    const lines = dedent(match[2]).split('\n')
    if (icon) lines[0] = `${icon} ${lines[0]}`
    text = text.slice(0, match.index) + lines.map((line) => (line ? `> ${line}` : '>')).join('\n') + text.slice(match.index + match[0].length)
  }

  text = text.replace(/<table\b[^>]*>[\s\S]*?<\/table>/g, tableToMarkdown)

  text = text
    // Toggles stay foldable, without Notion's attributes.
    .replace(/<(details|summary)\b[^>]*>/g, '<$1>')
    // Columns are only layout.
    .replace(/^[ \t]*<\/?columns?\b[^>]*>[ \t]*\n?/gm, '')
    .replace(/<\/?columns?\b[^>]*>/g, '')
    // Colour and underline spans keep their text.
    .replace(/<span\b[^>]*>([\s\S]*?)<\/span>/g, '$1')
    // Empty blocks.
    .replace(/<(?:empty-block|p)\s*\/>/g, '')
    // Block attributes after a line: `## Heading {color="blue"}`.
    .replace(/[ \t]+\{(?:[a-z-]+="[^"]*"\s*)+\}[ \t]*$/gim, '')
    // A tab per level for children: markdown wants spaces.
    .replace(/^\t+/gm, (tabs) => '    '.repeat(tabs.length))
    .replace(/\n{3,}/g, '\n\n')

  return text.trim()
}

function dedent(text: string): string {
  const lines = text.replace(/^\n+|\s+$/g, '').split('\n')
  const indent = Math.min(...lines.filter((line) => line.trim()).map((line) => /^[\t ]*/.exec(line)![0].length))
  return lines.map((line) => line.slice(Number.isFinite(indent) ? indent : 0)).join('\n')
}

/** A Notion `<table>` as a pipe table: the first row is the header (markdown needs one). */
function tableToMarkdown(table: string): string {
  const rows = [...table.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)].map((row) =>
    [...row[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/g)].map((cell) => cell[1].trim().replace(/\s*\n\s*/g, '<br>').replace(/\|/g, '\\|')),
  )
  if (!rows.length) return table
  const width = Math.max(...rows.map((row) => row.length))
  const line = (cells: string[]) => `| ${Array.from({ length: width }, (_, index) => cells[index] ?? '').join(' | ')} |`
  return [line(rows[0]), line(Array(width).fill('---')), ...rows.slice(1).map(line)].join('\n')
}

/** Images in the page that Scop can download: signed links Notion hands out, no other sign-in needed. */
export function notionImages(page: NotionPage): string[] {
  const urls = new Set<string>()
  for (const match of page.body.matchAll(/!\[[^\]]*\]\((https:\/\/[^\s)]+)\)/g)) urls.add(match[1])
  return [...urls]
}

/** The page as one markdown document. `localImages` maps image URLs to the saved files' names. */
export function notionMarkdown(page: NotionPage, localImages: Map<string, string> = new Map()): string {
  const body = page.body.replace(/(!\[[^\]]*\]\()(https:\/\/[^\s)]+)\)/g, (all, start: string, url: string) => (localImages.has(url) ? `${start}${localImages.get(url)})` : all))
  const lines = [`# ${page.title}`, '', `Notion page: ${page.url}`]
  const facts: [string, string][] = [...(page.path.length ? [['In', page.path.join(' › ')] as [string, string]] : []), ...page.properties]
  if (facts.length) lines.push('', ...facts.map(([name, value]) => `- ${name}: ${value}`))
  lines.push('', body || '_This page is empty._')
  return `${lines.join('\n')}\n`
}

const clip = (text: string) => {
  const line = text.split('\n')[0].trim()
  return line.length > 160 ? `${line.slice(0, 160)}…` : line
}

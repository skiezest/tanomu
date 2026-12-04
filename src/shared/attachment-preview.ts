import type { StatusCategory } from './types'

/**
 * What an attachment shows on its card: who said what where for a Slack thread,
 * the id, status and title for a Linear issue, the first lines for a document
 * or a source file. Everything here is read from the file's name and (once
 * loaded) its text, so attachments saved before the cards existed get them too.
 */

export type AttachmentType = 'image' | 'video' | 'slack' | 'linear' | 'markdown' | 'code' | 'text' | 'data' | 'pdf' | 'file'

export interface SlackPreview {
  type: 'slack'
  /** "#ios-team", "a direct message". */
  where: string
  /** Empty until the text is read: the file name runs the author and the message together. */
  author: string
  /** The linked message (or the thread's first), as plain text. */
  text: string
  /** When that message was sent, if the file says. */
  at?: string
  /** Messages in the thread; undefined for a lone message. */
  messages?: number
  url?: string
}

export interface LinearPreview {
  type: 'linear'
  identifier: string
  title: string
  status?: string
  category: StatusCategory
  priority?: string
  assignee?: string
  project?: string
  comments?: number
  url?: string
}

export interface TextPreview {
  type: 'markdown' | 'code' | 'text' | 'data'
  /** A document's first heading, when it has one. */
  title?: string
  /** The first lines worth showing. */
  snippet: string
  lines: number
}

export type AttachmentPreview = SlackPreview | LinearPreview | TextPreview

const CODE_EXTENSIONS = new Set([
  'ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'swift', 'kt', 'java', 'py', 'rb', 'go', 'rs', 'c', 'h', 'cpp', 'hpp', 'm', 'mm', 'cs', 'php',
  'sh', 'zsh', 'bash', 'css', 'scss', 'html', 'xml', 'sql', 'graphql', 'yml', 'yaml', 'toml', 'plist', 'gradle', 'diff', 'patch',
])
const DATA_EXTENSIONS = new Set(['json', 'csv', 'tsv', 'jsonl'])
const TEXT_EXTENSIONS = new Set(['txt', 'log', 'rtf', 'env'])
const VIDEO_EXTENSIONS = new Set(['mp4', 'm4v', 'mov', 'webm'])

const LINEAR_NAME = /^([A-Z][A-Z0-9]*-\d+) (.+)$/
const SLACK_NAME = /^Slack (.+?) · (.*)$/

export function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.')
  return dot <= 0 ? '' : name.slice(dot + 1).toLowerCase()
}

const stem = (name: string) => (extensionOf(name) ? name.slice(0, name.lastIndexOf('.')) : name)

/** The kind of card an attachment gets, from its name and MIME type alone. */
export function attachmentType(attachment: { name: string; mime: string; kind?: string }): AttachmentType {
  const { name, mime } = attachment
  const extension = extensionOf(name)
  if (attachment.kind === 'image' || attachment.kind === 'screenshot' || mime.startsWith('image/')) return 'image'
  if (mime.startsWith('video/') || VIDEO_EXTENSIONS.has(extension)) return 'video'
  if (mime === 'application/pdf' || extension === 'pdf') return 'pdf'
  if (extension === 'md' || extension === 'markdown' || mime === 'text/markdown') {
    if (SLACK_NAME.test(stem(name))) return 'slack'
    if (LINEAR_NAME.test(stem(name))) return 'linear'
    return 'markdown'
  }
  if (DATA_EXTENSIONS.has(extension) || mime === 'application/json' || mime === 'text/csv') return 'data'
  if (CODE_EXTENSIONS.has(extension)) return 'code'
  if (TEXT_EXTENSIONS.has(extension) || mime.startsWith('text/')) return 'text'
  return 'file'
}

/** Types whose text is worth reading for the card and the viewer. */
export const isReadable = (type: AttachmentType) => type !== 'image' && type !== 'video' && type !== 'pdf' && type !== 'file'

/** The short tag on a file's tile: "TS", "PDF", "MD". */
export function fileBadge(name: string): string {
  const extension = extensionOf(name)
  return extension && extension.length <= 5 ? extension.toUpperCase() : 'FILE'
}

/**
 * What to show for an attachment. Without `text` (not loaded yet, or too big)
 * Slack and Linear files still say who, where and which issue, from their names.
 */
export function previewOf(attachment: { name: string; mime: string; kind?: string }, text?: string): AttachmentPreview | undefined {
  const type = attachmentType(attachment)
  const name = stem(attachment.name)
  if (type === 'slack' || (type === 'markdown' && text && /^# Slack (thread|message) in /.test(text))) {
    return (text && slackPreview(text)) || slackFromName(name)
  }
  if (type === 'linear' || (type === 'markdown' && text && /^# [A-Z][A-Z0-9]*-\d+ .*\n\nLinear issue: /.test(text))) {
    return (text && linearPreview(text)) || linearFromName(name)
  }
  if (!text || !isReadable(type)) return undefined
  return textPreview(text, type as TextPreview['type'])
}

function slackFromName(name: string): SlackPreview | undefined {
  const match = SLACK_NAME.exec(name)
  if (!match) return undefined
  // The file name can't hold "#", so a channel arrives bare: "ios-team".
  const where = /^a (direct message|conversation)$/.test(match[1]) ? match[1] : `#${match[1]}`
  return { type: 'slack', where, author: '', text: match[2].trim() }
}

function linearFromName(name: string): LinearPreview | undefined {
  const match = LINEAR_NAME.exec(name)
  return match ? { type: 'linear', identifier: match[1], title: match[2], category: 'todo' } : undefined
}

/** Reads the markdown Scop writes for a Slack link (see main/links/slack.ts). */
export function slackPreview(text: string): SlackPreview | undefined {
  const head = /^# Slack (thread|message) in (.+)$/m.exec(text)
  if (!head) return undefined
  const messages: { author: string; at: string; linked: boolean; text: string }[] = []
  const pattern = /^\*\*(.+?)\*\* · (\d{4}-\d{2}-\d{2} \d{2}:\d{2}) UTC( ★)?$/gm
  const marks = [...text.matchAll(pattern)]
  marks.forEach((mark, index) => {
    const start = mark.index + mark[0].length
    const end = index + 1 < marks.length ? marks[index + 1].index : text.length
    messages.push({ author: mark[1], at: `${mark[2].replace(' ', 'T')}:00Z`, linked: Boolean(mark[3]), text: text.slice(start, end) })
  })
  const shown = messages.find((m) => m.linked) ?? messages[0]
  if (!shown) return undefined
  const count = /^(\d+) messages$/m.exec(text)
  return {
    type: 'slack',
    where: head[2].trim(),
    author: shown.author,
    text: plain(shown.text),
    at: shown.at,
    messages: head[1] === 'thread' ? (count ? Number(count[1]) : messages.length) : undefined,
    url: /^Link: (\S+)$/m.exec(text)?.[1],
  }
}

/** Reads the markdown Scop writes for a Linear issue (see main/links/linear.ts). */
export function linearPreview(text: string): LinearPreview | undefined {
  const head = /^# ([A-Z][A-Z0-9]*-\d+) (.+)$/m.exec(text)
  if (!head) return undefined
  // Facts sit between the title and the description; a "- Status:" line in the body isn't one.
  const facts = text.slice(0, text.indexOf('\n## ') === -1 ? undefined : text.indexOf('\n## '))
  const fact = (name: string) => new RegExp(`^- ${name}: (.+)$`, 'm').exec(facts)?.[1].trim()
  const status = fact('Status')
  const comments = /^## Comments \((\d+)\)$/m.exec(text)
  return {
    type: 'linear',
    identifier: head[1],
    title: head[2].trim(),
    status,
    category: linearCategory(status),
    priority: fact('Priority'),
    assignee: fact('Assignee'),
    project: fact('Project'),
    comments: comments ? Number(comments[1]) : undefined,
    url: /^Linear issue: (\S+)$/m.exec(facts)?.[1],
  }
}

/** Which of Scop's status glyphs fits a Linear status, going by its name (teams name their own). */
export function linearCategory(status: string | undefined): StatusCategory {
  const name = (status ?? '').toLowerCase()
  if (!name) return 'todo'
  if (/cancel|duplicate|won.?t|declined|archiv/.test(name)) return 'canceled'
  if (/done|complete|shipped|released|merged|closed|fixed|resolved/.test(name)) return 'done'
  if (/review|qa|testing|verify/.test(name)) return 'review'
  if (/progress|started|doing|develop|active|working/.test(name)) return 'active'
  if (/backlog|triage|icebox|later|someday/.test(name)) return 'backlog'
  return 'todo'
}

const SNIPPET_LINES = 4
const SNIPPET_CHARS = 280

export function textPreview(text: string, type: TextPreview['type']): TextPreview {
  const lines = text.split('\n')
  const count = lines.length - (text.endsWith('\n') ? 1 : 0)
  if (type === 'markdown') {
    const titleIndex = lines.findIndex((line) => /^#{1,6} \S/.test(line))
    const title = titleIndex === -1 ? undefined : plain(lines[titleIndex].replace(/^#+ /, ''))
    const body = lines.filter((line, index) => index !== titleIndex && line.trim() && !/^(#{1,6} |---+$|```)/.test(line))
    return { type, title, snippet: body.slice(0, SNIPPET_LINES).map(plain).filter(Boolean).join(' ').slice(0, SNIPPET_CHARS), lines: count }
  }
  // Code keeps its lines and indentation; blank lines and long tails don't earn the space.
  const shown = lines.filter((line) => line.trim()).slice(0, SNIPPET_LINES).map((line) => line.replace(/\t/g, '  ').slice(0, 120))
  return { type, snippet: shown.join('\n'), lines: count }
}

/** Markdown down to the words: for one or two lines on a card. */
function plain(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s*(?:[-*+]|\d+\.) /gm, '')
    .replace(/^\s*>+ ?/gm, '')
    .replace(/(\*\*|__|~~|`)/g, '')
    .replace(/(^|\s)[*_](\S[^*_]*\S|\S)[*_](?=\s|[.,;:!?]|$)/g, '$1$2')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Pages in a PDF, from its page tree's /Count. Undefined when the tree is
 * inside a compressed object stream, which plain text can't see.
 */
export function pdfPageCount(bytes: Uint8Array): number | undefined {
  let source = ''
  // Latin-1 by hand: the structure is ASCII and the binary streams between must not throw.
  for (let i = 0; i < bytes.length; i += 0x8000) source += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  let pages: number | undefined
  for (const match of source.matchAll(/\/Type\s*\/Pages\b[^]{0,400}?\/Count\s+(\d+)|\/Count\s+(\d+)[^]{0,400}?\/Type\s*\/Pages\b/g)) {
    const count = Number(match[1] ?? match[2])
    if (count > 0 && (pages === undefined || count > pages)) pages = count
  }
  return pages
}

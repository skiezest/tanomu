/**
 * Slack: reads the thread a message link points at (or, for a message outside
 * a thread, the few messages before it) with the user's own token, and writes
 * it out as markdown with names and channels resolved. Plain Node.
 */

type Fetch = (url: string, init: RequestInit) => Promise<Response>

export interface SlackMessage {
  ts: string
  text?: string
  user?: string
  username?: string
  bot_profile?: { name?: string }
  reply_count?: number
  thread_ts?: string
  files?: SlackFile[]
}

export interface SlackFile {
  id: string
  name?: string
  title?: string
  mimetype?: string
  size?: number
  url_private?: string
  permalink?: string
}

export interface SlackThread {
  channel: { id: string; name?: string; isPrivate?: boolean; isIm?: boolean }
  team?: string
  /** The linked message's ts. */
  linked: string
  /** True when `messages` is a thread; otherwise it's the linked message with the ones before it. */
  isThread: boolean
  messages: SlackMessage[]
  /** User id → display name. */
  names: Map<string, string>
}

/** Messages shown before a linked message that isn't in a thread. */
const CONTEXT_BEFORE = 5
const THREAD_LIMIT = 200

/** What each Slack error means for the user, keyed by Slack's error code. */
const ERRORS: Record<string, string> = {
  channel_not_found: 'Slack can’t find that channel with your token. Is the link from another workspace, or a private channel you’re not in?',
  not_in_channel: 'Your Slack token isn’t in that channel.',
  thread_not_found: 'Slack can’t find that message. It may have been deleted.',
  message_not_found: 'Slack can’t find that message. It may have been deleted.',
  ratelimited: 'Slack is rate limiting Tanomu. Try again in a minute.',
}
const AUTH_ERRORS = new Set(['invalid_auth', 'not_authed', 'token_revoked', 'token_expired', 'account_inactive'])

export class SlackError extends Error {
  constructor(
    message: string,
    readonly auth = false,
  ) {
    super(message)
  }
}

async function call<T>(fetch: Fetch, token: string, method: string, params: Record<string, string> = {}): Promise<T> {
  const response = await fetch(`https://slack.com/api/${method}?${new URLSearchParams(params)}`, { headers: { Authorization: `Bearer ${token}` } })
  if (response.status === 429) throw new SlackError(ERRORS.ratelimited)
  const body = (await response.json().catch(() => ({ ok: false, error: `http_${response.status}` }))) as { ok: boolean; error?: string; needed?: string } & T
  if (body.ok) return body
  const code = body.error ?? 'unknown_error'
  if (AUTH_ERRORS.has(code)) throw new SlackError('Slack refused the token. Paste a new one in Settings › Integrations.', true)
  if (code === 'missing_scope') throw new SlackError(`Your Slack token is missing the ${body.needed ?? 'needed'} scope. Add it to your Slack app and reinstall it.`)
  throw new SlackError(ERRORS[code] ?? `Slack answered “${code}” for ${method}.`)
}

/** Checks a token and names the account: "dana at Opal". */
export async function slackAccount(fetch: Fetch, token: string): Promise<string> {
  const auth = await call<{ user: string; team: string }>(fetch, token, 'auth.test')
  return `${auth.user} at ${auth.team}`
}

export async function fetchSlackThread(fetch: Fetch, token: string, channel: string, ts: string, threadTs?: string): Promise<SlackThread> {
  const [info, auth] = await Promise.all([
    call<{ channel: { id: string; name?: string; is_private?: boolean; is_im?: boolean } }>(fetch, token, 'conversations.info', { channel }),
    call<{ team: string }>(fetch, token, 'auth.test').catch(() => undefined),
  ])
  const replies = await call<{ messages: SlackMessage[] }>(fetch, token, 'conversations.replies', { channel, ts: threadTs ?? ts, limit: String(THREAD_LIMIT) })
  let messages = replies.messages
  const isThread = messages.length > 1 || Boolean(threadTs)
  if (!isThread) {
    // A lone message: the conversation around it is the context.
    const history = await call<{ messages: SlackMessage[] }>(fetch, token, 'conversations.history', {
      channel,
      latest: ts,
      inclusive: 'true',
      limit: String(CONTEXT_BEFORE + 1),
    }).catch(() => ({ messages }))
    messages = [...history.messages].sort((a, b) => Number(a.ts) - Number(b.ts))
  }
  const names = await resolveNames(fetch, token, messages)
  return {
    channel: { id: info.channel.id, name: info.channel.name, isPrivate: info.channel.is_private, isIm: info.channel.is_im },
    team: auth?.team,
    linked: ts,
    isThread,
    messages,
    names,
  }
}

/** Names of everyone who wrote or was mentioned. Unknown ids keep their id. */
async function resolveNames(fetch: Fetch, token: string, messages: SlackMessage[]): Promise<Map<string, string>> {
  const ids = new Set<string>()
  for (const message of messages) {
    if (message.user) ids.add(message.user)
    for (const match of (message.text ?? '').matchAll(/<@([UW][A-Z0-9]+)(?:\|[^>]*)?>/g)) ids.add(match[1])
  }
  const names = new Map<string, string>()
  await Promise.all(
    [...ids].map(async (id) => {
      const result = await call<{ user: { name: string; real_name?: string; profile?: { display_name?: string; real_name?: string } } }>(fetch, token, 'users.info', { user: id }).catch(() => undefined)
      const user = result?.user
      if (user) names.set(id, user.profile?.display_name || user.profile?.real_name || user.real_name || user.name)
    }),
  )
  return names
}

/** Slack's message markup → markdown: mentions, channels, links and entities. */
export function slackText(text: string, names: Map<string, string>): string {
  return text
    .replace(/<@([UW][A-Z0-9]+)(?:\|([^>]*))?>/g, (_, id: string, label?: string) => `@${names.get(id) ?? label ?? id}`)
    .replace(/<#[A-Z0-9]+\|([^>]*)>/g, (_, name: string) => `#${name}`)
    .replace(/<#([A-Z0-9]+)>/g, (_, id: string) => `#${id}`)
    .replace(/<!subteam\^[A-Z0-9]+\|([^>]*)>/g, (_, name: string) => name)
    .replace(/<!(here|channel|everyone)(?:\|[^>]*)?>/g, (_, who: string) => `@${who}`)
    .replace(/<!date\^\d+\^[^|>]*\|([^>]*)>/g, (_, fallback: string) => fallback)
    .replace(/<((?:https?|mailto):[^|>]+)\|([^>]+)>/g, (_, url: string, label: string) => `[${label}](${url})`)
    .replace(/<((?:https?|mailto):[^>]+)>/g, (_, url: string) => url)
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
}

function author(message: SlackMessage, names: Map<string, string>): string {
  return (message.user && names.get(message.user)) || message.bot_profile?.name || message.username || message.user || 'Someone'
}

export function slackWhere(thread: SlackThread): string {
  if (thread.channel.isIm) return 'a direct message'
  return thread.channel.name ? `#${thread.channel.name}` : 'a conversation'
}

export function slackTitle(thread: SlackThread): string {
  const linked = thread.messages.find((m) => m.ts === thread.linked) ?? thread.messages[0]
  const text = linked ? slackText(linked.text ?? '', thread.names).replace(/\s+/g, ' ').trim() : ''
  const snippet = text.length > 60 ? `${text.slice(0, 59)}…` : text
  return `${slackWhere(thread)} · ${linked ? author(linked, thread.names) : 'Slack'}${snippet ? `: ${snippet}` : ''}`
}

/** Image files worth downloading, in thread order. */
export function slackImages(thread: SlackThread): SlackFile[] {
  return thread.messages.flatMap((m) => m.files ?? []).filter((f) => f.mimetype?.startsWith('image/') && f.url_private)
}

/** The thread as markdown. `localFiles` maps file ids to the saved files' names. */
export function slackMarkdown(thread: SlackThread, url: string, localFiles: Map<string, string> = new Map()): string {
  const kind = thread.isThread ? `Slack thread in ${slackWhere(thread)}` : `Slack message in ${slackWhere(thread)}`
  const lines = [`# ${kind}`, '', `Link: ${url}`]
  if (thread.team) lines.push(`Workspace: ${thread.team}`)
  if (thread.isThread) lines.push(`${thread.messages.length} messages`)
  else lines.push(`The linked message is marked ★; the ones before it are for context.`)
  for (const message of thread.messages) {
    const star = !thread.isThread && message.ts === thread.linked ? ' ★' : ''
    lines.push('', `**${author(message, thread.names)}** · ${time(message.ts)}${star}`, '', slackText(message.text ?? '', thread.names).trim() || '_(no text)_')
    for (const file of message.files ?? []) {
      const name = file.title || file.name || 'file'
      const local = localFiles.get(file.id)
      lines.push(local ? `![${name}](${local})` : `- File: ${name}${file.permalink ? ` (${file.permalink})` : ''}`)
    }
  }
  return `${lines.join('\n')}\n`
}

const time = (ts: string) => new Date(Number(ts) * 1000).toISOString().slice(0, 16).replace('T', ' ') + ' UTC'

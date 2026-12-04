/**
 * Linear: reads one issue (with its comments, sub-issues, relations and links)
 * through the GraphQL API with the user's personal API key, and writes it out
 * as markdown. Plain Node: `fetch` is injected so tests can stub it.
 */

export const LINEAR_API = 'https://api.linear.app/graphql'

type Fetch = (url: string, init: RequestInit) => Promise<Response>

export interface LinearIssue {
  identifier: string
  title: string
  url: string
  description?: string | null
  priorityLabel?: string | null
  estimate?: number | null
  dueDate?: string | null
  createdAt: string
  state?: { name: string } | null
  assignee?: { name: string } | null
  creator?: { name: string } | null
  team?: { key: string; name: string } | null
  project?: { name: string; url: string } | null
  cycle?: { name?: string | null; number: number } | null
  labels: { nodes: { name: string }[] }
  parent?: { identifier: string; title: string; url: string } | null
  children: { nodes: { identifier: string; title: string; url: string; state?: { name: string } | null }[] }
  relations: { nodes: { type: string; relatedIssue: { identifier: string; title: string; url: string } }[] }
  attachments: { nodes: { title: string; subtitle?: string | null; url: string }[] }
  comments: { nodes: LinearComment[] }
}

interface LinearComment {
  id: string
  body: string
  createdAt: string
  user?: { name: string } | null
  botActor?: { name?: string | null } | null
  parent?: { id: string } | null
}

const ISSUE_QUERY = `query ScopIssue($id: String!) {
  issue(id: $id) {
    identifier title url description priorityLabel estimate dueDate createdAt
    state { name } assignee { name } creator { name } team { key name }
    project { name url } cycle { name number } labels { nodes { name } }
    parent { identifier title url }
    children(first: 50) { nodes { identifier title url state { name } } }
    relations(first: 50) { nodes { type relatedIssue { identifier title url } } }
    attachments(first: 50) { nodes { title subtitle url } }
    comments(first: 100) { nodes { id body createdAt user { name } botActor { name } parent { id } } }
  }
}`

const VIEWER_QUERY = `query { viewer { name } organization { name } }`

export class LinearError extends Error {
  constructor(
    message: string,
    readonly auth = false,
  ) {
    super(message)
  }
}

async function graphql<T>(fetch: Fetch, token: string, query: string, variables: Record<string, unknown> = {}): Promise<T> {
  const response = await fetch(LINEAR_API, {
    method: 'POST',
    // Personal API keys go in the header as they are; OAuth tokens need "Bearer".
    headers: { 'Content-Type': 'application/json', Authorization: token.startsWith('lin_oauth_') ? `Bearer ${token}` : token },
    body: JSON.stringify({ query, variables }),
  })
  if (response.status === 401 || response.status === 403) throw new LinearError('Linear refused the API key. Paste a new one in Settings › Integrations.', true)
  const body = (await response.json().catch(() => ({}))) as { data?: T; errors?: { message: string; extensions?: { type?: string; code?: string } }[] }
  const error = body.errors?.[0]
  if (error) {
    const code = `${error.extensions?.type ?? ''} ${error.extensions?.code ?? ''}`.toLowerCase()
    if (code.includes('authentication')) throw new LinearError('Linear refused the API key. Paste a new one in Settings › Integrations.', true)
    throw new LinearError(error.message)
  }
  if (!response.ok || !body.data) throw new LinearError(`Linear answered ${response.status}.`)
  return body.data
}

/** Checks a key and names the account it belongs to: "Dana at Opal". */
export async function linearAccount(fetch: Fetch, token: string): Promise<string> {
  const data = await graphql<{ viewer: { name: string }; organization: { name: string } }>(fetch, token, VIEWER_QUERY)
  return `${data.viewer.name} at ${data.organization.name}`
}

export async function fetchLinearIssue(fetch: Fetch, token: string, identifier: string): Promise<LinearIssue> {
  try {
    const data = await graphql<{ issue: LinearIssue | null }>(fetch, token, ISSUE_QUERY, { id: identifier })
    if (!data.issue) throw new LinearError(`Linear has no issue ${identifier}.`)
    return data.issue
  } catch (error) {
    if (error instanceof LinearError && /not found|entity/i.test(error.message)) {
      throw new LinearError(`Linear couldn’t find ${identifier} with your key. Is it in another workspace?`)
    }
    throw error
  }
}

/** Uploaded images in the issue (Linear serves them only with the key). */
export function linearImages(issue: LinearIssue): string[] {
  const texts = [issue.description ?? '', ...issue.comments.nodes.map((c) => c.body)]
  const urls = new Set<string>()
  for (const text of texts) {
    for (const match of text.matchAll(/!\[[^\]]*\]\((https:\/\/uploads\.linear\.app\/[^\s)]+)\)/g)) urls.add(match[1])
  }
  return [...urls]
}

export function linearTitle(issue: LinearIssue): string {
  return `${issue.identifier} ${issue.title}`
}

/** The issue as one markdown document. `localImages` maps upload URLs to the saved files' names. */
export function linearMarkdown(issue: LinearIssue, localImages: Map<string, string> = new Map()): string {
  const local = (text: string) => text.replace(/(!\[[^\]]*\]\()(https:\/\/uploads\.linear\.app\/[^\s)]+)\)/g, (all, start: string, url: string) => (localImages.has(url) ? `${start}${localImages.get(url)})` : all))
  const facts = [
    ['Status', issue.state?.name],
    ['Priority', issue.priorityLabel && issue.priorityLabel !== 'No priority' ? issue.priorityLabel : undefined],
    ['Assignee', issue.assignee?.name],
    ['Team', issue.team?.name],
    ['Project', issue.project?.name],
    ['Cycle', issue.cycle ? issue.cycle.name || `Cycle ${issue.cycle.number}` : undefined],
    ['Labels', issue.labels.nodes.map((l) => l.name).join(', ') || undefined],
    ['Estimate', issue.estimate ?? undefined],
    ['Due', issue.dueDate],
    ['Created', `${day(issue.createdAt)}${issue.creator ? ` by ${issue.creator.name}` : ''}`],
  ].filter(([, value]) => value !== undefined && value !== null && value !== '')

  const lines = [`# ${issue.identifier} ${issue.title}`, '', `Linear issue: ${issue.url}`, '', ...facts.map(([name, value]) => `- ${name}: ${value}`)]
  if (issue.parent) lines.push(`- Parent: ${issue.parent.identifier} ${issue.parent.title} (${issue.parent.url})`)

  lines.push('', '## Description', '', local(issue.description?.trim() || '_No description._'))

  if (issue.children.nodes.length) {
    lines.push('', '## Sub-issues', '')
    for (const child of issue.children.nodes) lines.push(`- ${child.identifier} ${child.title}${child.state ? ` (${child.state.name})` : ''}: ${child.url}`)
  }
  if (issue.relations.nodes.length) {
    lines.push('', '## Related issues', '')
    for (const relation of issue.relations.nodes) {
      const { identifier, title, url } = relation.relatedIssue
      lines.push(`- ${relation.type.replace(/_/g, ' ')}: ${identifier} ${title} (${url})`)
    }
  }
  if (issue.attachments.nodes.length) {
    lines.push('', '## Links', '')
    for (const link of issue.attachments.nodes) lines.push(`- ${link.title}${link.subtitle ? ` (${link.subtitle})` : ''}: ${link.url}`)
  }

  const comments = [...issue.comments.nodes].sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  if (comments.length) {
    lines.push('', `## Comments (${comments.length})`)
    // Top-level comments in order, each followed by its replies.
    const replies = (id: string) => comments.filter((c) => c.parent?.id === id)
    const ids = new Set(comments.map((c) => c.id))
    for (const comment of comments.filter((c) => !c.parent || !ids.has(c.parent.id))) {
      lines.push('', commentHead(comment), '', local(comment.body.trim()))
      for (const reply of replies(comment.id)) lines.push('', `> ${commentHead(reply)} (reply)`, '>', ...local(reply.body.trim()).split('\n').map((l) => `> ${l}`))
    }
  }
  return `${lines.join('\n')}\n`
}

function commentHead(comment: LinearComment): string {
  const author = comment.user?.name ?? comment.botActor?.name ?? 'Someone'
  return `**${author}** · ${day(comment.createdAt)}`
}

const day = (iso: string) => iso.slice(0, 16).replace('T', ' ')

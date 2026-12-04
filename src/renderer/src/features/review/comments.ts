import type { FileDiff } from '@shared/review'
import type { ReviewComment, ThreadEntry } from '@shared/types'
import type { ReviewMaterial } from '@shared/review-materials'
import { reanchor, sideLines } from './anchor'

/**
 * Review comments over time: following edits, noticing when the agent changed
 * commented code, the follow-up prompt that sends a batch, and the agent's
 * answers read back from its messages. Pure.
 */

/** A diff as the review last loaded it: the parsed file, or null when the file no longer changes. */
export type LoadedDiffs = Map<string, FileDiff | null>

export interface Placement {
  /** Where the comment sits now; undefined when its lines are gone ("outdated"). */
  at?: { startLine: number; endLine: number }
}

/**
 * Where each comment on a loaded file sits in the current diff. Comments on
 * files not loaded yet are left out. With `stayPut`, a comment the agent has
 * acted on (sent, addressed) whose text is gone stays on its old lines when
 * they still show, so you see it next to the code that replaced it.
 */
export function placeComments(comments: ReviewComment[], diffs: LoadedDiffs, stayPut = false): Map<string, Placement> {
  const placed = new Map<string, Placement>()
  for (const comment of comments) {
    if (!diffs.has(comment.path)) continue
    const diff = diffs.get(comment.path)
    const lines = diff ? sideLines(diff, comment.side) : []
    let at = diff ? reanchor(comment, lines) : undefined
    if (!at && stayPut && comment.state !== 'pending' && lines.some((l) => l.no === comment.endLine)) {
      at = { startLine: comment.startLine, endLine: comment.endLine }
    }
    placed.set(comment.id, { at })
  }
  return placed
}

/**
 * Comments after a diff update: moved ones follow their code, and sent ones
 * whose lines the agent changed become "addressed" for you to check. Returns
 * the same array when nothing changed, so callers can skip a write.
 */
export function reconcileComments(comments: ReviewComment[], diffs: LoadedDiffs): ReviewComment[] {
  const placed = placeComments(comments, diffs)
  let changed = false
  const next = comments.map((comment) => {
    const placement = placed.get(comment.id)
    if (!placement || comment.state === 'resolved') return comment
    const { at } = placement
    if (!at) {
      if (comment.state !== 'sent') return comment
      changed = true
      return { ...comment, state: 'addressed' as const }
    }
    if (at.startLine === comment.startLine && at.endLine === comment.endLine) return comment
    changed = true
    return { ...comment, ...at }
  })
  return changed ? next : comments
}

/** Whether a comment was written on this diff: the task's own (no material), or the material on screen. */
export const onDiff = (comment: Pick<ReviewComment, 'material'>, material: string | undefined) => (comment.material ?? undefined) === material

export const commentRef = (comment: Pick<ReviewComment, 'ref'>) => `C${comment.ref}`

const lineRange = (comment: Pick<ReviewComment, 'startLine' | 'endLine'>) =>
  comment.startLine === comment.endLine ? `${comment.startLine}` : `${comment.startLine}-${comment.endLine}`

/** Markdown fence info for a path ("swift" for Foo.swift). */
export function fenceLanguage(path: string): string {
  const ext = path.split('.').pop()?.toLowerCase() ?? ''
  const known: Record<string, string> = { ts: 'ts', tsx: 'tsx', js: 'js', jsx: 'jsx', swift: 'swift', kt: 'kotlin', py: 'python', rb: 'ruby', go: 'go', rs: 'rust', java: 'java', css: 'css', html: 'html', json: 'json', md: 'md', sql: 'sql', sh: 'sh', yml: 'yaml', yaml: 'yaml', m: 'objc', strings: '' }
  return known[ext] ?? ''
}

/* ───────── Sending ───────── */

/** What the agent needs to know besides the comments themselves. */
export interface PromptContext {
  /** An overall note after the comments. */
  note?: string
  /** The agent's last answer to each comment, quoted when one goes again (reopened). */
  answers?: Map<string, string>
  /** The task's open pull request: the agent pushes its fixes to it. Nothing is posted to GitHub for it. */
  pr?: { number: number; url: string }
  /** The task's review materials, to say which diff a comment on one is about. */
  materials?: ReviewMaterial[]
}

const quote = (text: string) =>
  text
    .trim()
    .split('\n')
    .map((line) => `> ${line}`)
    .join('\n')

const prLine = (pr: NonNullable<PromptContext['pr']>) =>
  `This branch has pull request #${pr.number} open (${pr.url}). Once your changes are in, commit and push them so the pull request shows them.`

/** " · on “Part 2” (a..b)" for a comment written on one diff of a stack, "" on the task's own diff. */
function materialNote(comment: Pick<ReviewComment, 'material'>, materials: ReviewMaterial[] | undefined): string {
  const material = comment.material ? materials?.find((m) => m.id === comment.material) : undefined
  return material?.kind === 'diff' ? ` · on “${material.title}” (${material.base}..${material.head})` : ''
}

/**
 * The follow-up message that sends a batch of comments to the task's agent:
 * each one quotes its file, lines and code, so the agent needn't guess, and the
 * agent is asked to answer each by number. A comment going again (reopened)
 * says so and quotes the agent's last answer.
 */
export function reviewPrompt(comments: ReviewComment[], context: PromptContext = {}): string {
  const parts: string[] = []
  if (comments.length) {
    const refs = comments.map(commentRef)
    parts.push(
      `Review comments on your changes (${refs.join(', ')}), each on the lines quoted under it. ` +
        'If one asks a question, answer it; if it asks for a change, make it in this worktree. ' +
        `When you finish, answer each in your last message on its own line starting with its number, like “${refs[0]}: Renamed it.”`,
    )
    if (context.pr) parts.push(prLine(context.pr))
    for (const comment of comments) {
      const side = comment.side === 'old' ? ' (removed lines)' : ''
      const again = comment.sentAt ? ' · reopened: not done yet' : ''
      const answer = comment.sentAt ? context.answers?.get(comment.id) : undefined
      parts.push(
        [
          `**${commentRef(comment)} · \`${comment.path}:${lineRange(comment)}\`**${side}${materialNote(comment, context.materials)}${again}`,
          '```' + fenceLanguage(comment.path),
          ...comment.anchor,
          '```',
          quote(comment.text),
          ...(answer ? ['', `You answered before: ${answer}`] : []),
        ].join('\n'),
      )
    }
  }
  if (context.note?.trim()) parts.push(comments.length ? `Overall: ${context.note.trim()}` : context.note.trim())
  return parts.join('\n\n')
}

/* ───────── The agent's answers ───────── */

/** "C3: Renamed it." lines in an agent's message, by comment number. */
export function parseCommentReplies(text: string): Map<number, string> {
  const replies = new Map<number, string>()
  for (const line of text.split('\n')) {
    const match = /^\s*(?:[-*]\s+)?(?:\*\*)?\[?C(\d+)\]?(?:\*\*)?\s*[:.)–—-]\s*(?:\*\*)?\s*(.+)$/.exec(line)
    if (match) replies.set(Number(match[1]), match[2].trim())
  }
  return replies
}

/** The agent's latest answer to each sent comment, from its messages after the comment was sent. */
export function commentReplies(comments: ReviewComment[], thread: ThreadEntry[]): Map<string, string> {
  const answers = new Map<string, string>()
  const sent = comments.filter((c) => c.sentAt)
  if (!sent.length) return answers
  for (const entry of thread) {
    if (entry.kind !== 'message' || entry.author !== 'agent' || entry.agent?.parentId) continue
    const replies = parseCommentReplies(entry.text)
    for (const comment of sent) {
      const reply = replies.get(comment.ref)
      if (reply && entry.createdAt >= comment.sentAt!) answers.set(comment.id, reply)
    }
  }
  return answers
}

/**
 * What a comment sent on its own says to the agent: where it is, the lines quoted, then what you wrote. It reads like
 * any message, so the agent answers it in its reply (shown under the lines, see askedAnswers). With the task's PR
 * open, a change asked for goes to it.
 */
export function askPrompt(
  comment: Pick<ReviewComment, 'path' | 'side' | 'startLine' | 'endLine' | 'anchor' | 'text' | 'material'>,
  context: Pick<PromptContext, 'pr' | 'materials'> = {},
): string {
  const quoted = comment.anchor.length ? `\n\n\`\`\`${fenceLanguage(comment.path)}\n${comment.anchor.join('\n')}\n\`\`\`` : ''
  const where = `About \`${comment.path}:${lineRange(comment)}\`${comment.side === 'old' ? ' (removed lines)' : ''}${materialNote(comment, context.materials)}`
  const pr = context.pr ? `\n\nIf this asks for a change: ${prLine(context.pr)}` : ''
  return `${where}:${quoted}\n\n${comment.text.trim()}${pr}`
}

/**
 * The agent's answer to each comment sent on its own: its last message of the turn that took it, read from the
 * thread. The turn starts at your message carrying the comment and ends at the next message you write after the
 * agent has spoken, so a later question never borrows this one's answer. Questions queued together share one.
 */
export function askedAnswers(comments: ReviewComment[], thread: ThreadEntry[]): Map<string, string> {
  const answers = new Map<string, string>()
  for (const comment of comments) {
    if (!comment.asked || !comment.sentAt) continue
    const text = comment.text.trim()
    const from = thread.findIndex((e) => e.kind === 'message' && e.author === 'user' && e.createdAt >= comment.sentAt! && e.text.includes(text))
    if (from === -1) continue
    let answer: string | undefined
    for (const entry of thread.slice(from + 1)) {
      if (entry.kind !== 'message' || entry.agent?.parentId) continue
      if (entry.author === 'user') {
        if (answer) break
        continue
      }
      answer = entry.text
    }
    if (answer) answers.set(comment.id, answer)
  }
  return answers
}

/** Open comments in reading order: by the file's place in the diff, then by line. Comments on files no longer changed are left out. */
export function openInOrder<T extends Pick<ReviewComment, 'path' | 'startLine' | 'state'>>(comments: T[], paths: string[]): T[] {
  const order = new Map(paths.map((path, i) => [path, i]))
  return comments
    .filter((c) => c.state !== 'resolved' && order.has(c.path))
    .sort((a, b) => order.get(a.path)! - order.get(b.path)! || a.startLine - b.startLine)
}

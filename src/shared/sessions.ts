import type { AgentProvider, ISODate, Task } from './types'

/**
 * Work started in Claude Code or Codex, brought into Scop as a task. Scop reads the
 * CLIs' own session files on this Mac (never copies them anywhere), shows the ones
 * for a project's folder, and turns one into a task that resumes the same session.
 */

export type SessionTool = AgentProvider

export const SESSION_TOOL_NAMES: Record<SessionTool, string> = { claude: 'Claude Code', codex: 'Codex' }

/** A Claude Code or Codex session found on disk, summarized for the import list. */
export interface ExternalSession {
  tool: SessionTool
  id: string
  title: string
  /** Where it ran; a session only resumes in the folder it ran in. */
  cwd: string
  branch?: string
  /**
   * Set when the session ran elsewhere (another app's folder) but did its work here: the folder
   * it kept working in. It can't resume from here, so its task starts a new conversation there.
   */
  workedIn?: string
  /** Ran in a linked worktree of the repository (not its main checkout), so it has a branch of its own. */
  inWorktree?: boolean
  /** The repository's main branch, which a worktree session's branch is reviewed against. */
  base?: string
  startedAt: ISODate
  updatedAt: ISODate
  /** The user's own messages, oldest first, each clipped. */
  prompts: string[]
  /** The agent's last message, clipped: where the work stopped. */
  lastReply?: string
  prUrl?: string
  /** Its folder still exists, so the session can carry on where it ran. */
  resumable: boolean
  /** Written to in the last few minutes: probably still open in its own app. */
  live: boolean
}

/** What sets a repository up for agents, as Claude Code and Codex read it. */
export interface RepoSetup {
  /** Instruction files at the root: CLAUDE.md, AGENTS.md… */
  instructions: string[]
  /** Skill folders found (.claude/skills, .agents/skills, .codex/skills). */
  skillDirs: string[]
  skills: number
  /** .claude/settings.json (hooks, permissions) is present. */
  claudeSettings: boolean
  /** .mcp.json is present. */
  mcp: boolean
}

/** Where an imported task came from; its session is continued, not started over. */
export interface TaskOrigin {
  tool: SessionTool
  sessionId: string
  title: string
  importedAt: ISODate
}

/** A Codex thread stays live this long after its last write; so does a Claude Code session. */
export const LIVE_MS = 3 * 60_000

const PROMPT_CHARS = 1200
const REPLY_CHARS = 1500
const MAX_PROMPTS = 12

/**
 * Claude Code keeps a folder's sessions in ~/.claude/projects/<folder>, the path with
 * every character other than a letter or digit turned into "-".
 */
export const claudeProjectDir = (folder: string) => folder.replace(/[^a-zA-Z0-9]/g, '-')

/** Whether `path` is `folder` or inside it. */
export function within(path: string, folder: string): boolean {
  const root = folder.replace(/\/+$/, '')
  return path === root || path.startsWith(`${root}/`)
}

type Parsed = Omit<ExternalSession, 'resumable' | 'live' | 'updatedAt' | 'base' | 'inWorktree' | 'workedIn'> & { updatedAt?: ISODate }

/* ───────── Claude Code ───────── */

/**
 * Reads a Claude Code session file (JSONL). Pass whatever lines were read, e.g. the
 * head and tail of a large file: titles and the latest branch are repeated near the end.
 */
export function parseClaudeSession(lines: readonly string[], fallbackId: string): Parsed | undefined {
  let id = fallbackId
  let cwd = ''
  let branch: string | undefined
  let startedAt = ''
  let updatedAt: string | undefined
  let customTitle: string | undefined
  let aiTitle: string | undefined
  let prUrl: string | undefined
  let lastReply: string | undefined
  const prompts: string[] = []

  for (const line of lines) {
    const entry = parseLine(line)
    if (!entry) continue
    if (typeof entry.sessionId === 'string') id = entry.sessionId
    switch (entry.type) {
      case 'custom-title':
        if (typeof entry.customTitle === 'string' && entry.customTitle.trim()) customTitle = entry.customTitle.trim()
        continue
      case 'ai-title':
        if (typeof entry.aiTitle === 'string' && entry.aiTitle.trim()) aiTitle = entry.aiTitle.trim()
        continue
      case 'pr-link':
        if (typeof entry.prUrl === 'string') prUrl = entry.prUrl
        continue
      case 'relocated':
        if (typeof entry.relocatedCwd === 'string') cwd = entry.relocatedCwd
        continue
      case 'user':
      case 'assistant':
        break
      default:
        continue
    }
    if (entry.isSidechain) continue
    if (typeof entry.cwd === 'string') cwd = entry.cwd
    if (typeof entry.gitBranch === 'string' && entry.gitBranch && entry.gitBranch !== 'HEAD') branch = entry.gitBranch
    if (typeof entry.timestamp === 'string') {
      startedAt ||= entry.timestamp
      updatedAt = entry.timestamp
    }
    const content = (entry.message as { content?: unknown } | undefined)?.content
    if (entry.type === 'user') {
      if (entry.isMeta || entry.toolUseResult !== undefined) continue
      const text = userText(content)
      if (text) prompts.push(text)
    } else {
      const text = textBlocks(content)
      if (text) lastReply = text
    }
  }

  if (!cwd || prompts.length === 0) return undefined
  return {
    tool: 'claude',
    id,
    title: customTitle ?? aiTitle ?? firstLine(prompts[0]),
    cwd,
    branch,
    startedAt,
    updatedAt,
    prompts: keepPrompts(prompts),
    lastReply: lastReply && clip(lastReply, REPLY_CHARS),
    prUrl,
  }
}

/** A user turn's own words: text blocks, slash commands as typed, and none of the harness's injected blocks. */
function userText(content: unknown): string {
  const raw = typeof content === 'string' ? content : Array.isArray(content) && content.some((b) => b?.type === 'tool_result') ? '' : textBlocks(content)
  const command = raw.match(/<command-name>([^<]*)<\/command-name>/)
  if (command) {
    const args = raw.match(/<command-args>([\s\S]*?)<\/command-args>/)?.[1]?.trim()
    return [command[1].trim(), args].filter(Boolean).join(' ')
  }
  if (/^\s*(<local-command-|Caveat:|\[Request interrupted)/.test(raw)) return ''
  const text = raw.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '').trim()
  // Messages relayed by another app arrive wrapped in its tags; keep the words inside them.
  if (!text.startsWith('<')) return text
  const words = text.replace(/<[^>]+>/g, ' ').replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim()
  return words.replace(/&(#39|quot|lt|gt|amp);/g, (_, name: string) => ENTITIES[name])
}

/** A preamble an app adds to relayed messages, which says nothing about the work. */
const HARNESS_LINE = /^\s*The note below was written by /

const ENTITIES: Record<string, string> = { '#39': "'", quot: '"', lt: '<', gt: '>', amp: '&' }

function textBlocks(content: unknown): string {
  if (typeof content === 'string') return content.trim()
  if (!Array.isArray(content)) return ''
  return content
    .filter((block): block is { type: 'text'; text: string } => block?.type === 'text' && typeof block.text === 'string')
    .map((block) => block.text)
    .join('\n')
    .trim()
}

/* ───────── Codex ───────── */

/** Reads a Codex rollout file (JSONL): its session_meta line, then the thread's items. */
export function parseCodexSession(lines: readonly string[], threadName?: string): Parsed | undefined {
  let id = ''
  let cwd = ''
  let branch: string | undefined
  let startedAt = ''
  let updatedAt: string | undefined
  let lastReply: string | undefined
  let finalMessage: string | undefined
  const prompts: string[] = []
  const eventPrompts: string[] = []

  for (const line of lines) {
    const entry = parseLine(line)
    if (!entry) continue
    const payload = (entry.payload ?? {}) as Record<string, unknown>
    if (typeof entry.timestamp === 'string') updatedAt = entry.timestamp
    if (entry.type === 'session_meta') {
      id = String(payload.id ?? payload.session_id ?? '')
      cwd = typeof payload.cwd === 'string' ? payload.cwd : ''
      startedAt = typeof payload.timestamp === 'string' ? payload.timestamp : startedAt
      const git = payload.git as { branch?: unknown } | undefined
      if (typeof git?.branch === 'string' && git.branch) branch = git.branch
    } else if (entry.type === 'response_item' && payload.type === 'message') {
      const parts = Array.isArray(payload.content) ? (payload.content as { type?: string; text?: string }[]) : []
      const text = parts
        .filter((p) => typeof p.text === 'string' && (p.type === 'input_text' || p.type === 'output_text'))
        .map((p) => p.text)
        .join('\n')
        .trim()
      if (!text) continue
      if (payload.role === 'user' && !isCodexContext(text)) prompts.push(text)
      if (payload.role === 'assistant') lastReply = text
    } else if (entry.type === 'event_msg') {
      if (payload.type === 'user_message' && typeof payload.message === 'string' && !isCodexContext(payload.message)) eventPrompts.push(payload.message.trim())
      if (payload.type === 'task_complete' && typeof payload.last_agent_message === 'string') finalMessage = payload.last_agent_message
    }
  }

  const said = prompts.length ? prompts : eventPrompts
  if (!id || !cwd || said.length === 0) return undefined
  const reply = lastReply ?? finalMessage
  return {
    tool: 'codex',
    id,
    title: threadName?.trim() || firstLine(said[0]),
    cwd,
    branch,
    startedAt: startedAt || updatedAt || '',
    updatedAt,
    prompts: keepPrompts(said),
    lastReply: reply && clip(reply.trim(), REPLY_CHARS),
  }
}

/** Codex sends the environment, AGENTS.md and its own instructions as user messages wrapped in tags. */
const isCodexContext = (text: string) => /^\s*(<[a-z_-]+[\s>]|# AGENTS\.md)/i.test(text)

/** Mentions of a folder it takes to count as having worked in it, rather than glancing at it. */
const MIN_MENTIONS = 3

/** The folder a session's commands and edits mention most, when it mentions one of `folders` often enough. */
export function workedInFolder(text: string, folders: readonly string[]): string | undefined {
  let best: string | undefined
  let bestCount = 0
  for (const folder of folders) {
    const root = folder.replace(/\/+$/, '')
    const pattern = new RegExp(`${root.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=[/"'\\s\`;)]|$)`, 'g')
    const count = text.match(pattern)?.length ?? 0
    if (count > bestCount) {
      best = root
      bestCount = count
    }
  }
  return bestCount >= MIN_MENTIONS ? best : undefined
}

/** Sessions Scop itself ran (the Delegate, task agents) aren't work to import. */
export function isScopSession(session: Pick<ExternalSession, 'prompts'>): boolean {
  const first = session.prompts[0] ?? ''
  return first.startsWith('## Tanomu now') || first.startsWith('## Scop now') || first.startsWith('<scop-instructions>')
}

/* ───────── Into a task ───────── */

/** The imported task's description: the user's own words first, then where the work stopped. */
export function importedDescription(session: ExternalSession): string {
  const tool = SESSION_TOOL_NAMES[session.tool]
  const where = [session.branch && `on branch \`${session.branch}\``, `in \`${session.workedIn ?? session.cwd}\``].filter(Boolean).join(' ')
  const lines = [`Continued from a ${tool} session ${where}.`]
  if (session.prUrl) lines.push('', `Pull request: ${session.prUrl}`)
  lines.push('', '## What was asked', '')
  const [first, ...later] = session.prompts
  lines.push(quote(first))
  for (const prompt of later) lines.push('', quote(prompt))
  if (session.lastReply) lines.push('', `## Where ${tool} left off`, '', session.lastReply)
  return lines.join('\n')
}

/** The first turn Scop gives an imported session: it now reports on a ticket. */
export function handoverPrompt(taskKey: string): string {
  return [
    `This conversation has moved into Tanomu as task ${taskKey}. The user now follows it on their Tanomu board, often from their phone, so from here on report on the ticket with the scop tools as your instructions describe.`,
    'Check where things stand (the branch, uncommitted changes, anything left unfinished), post a short progress note saying what is done and what is left, then carry on with what is left. If nothing is left, write the review brief and move the task to Review.',
  ].join('\n\n')
}

/**
 * The CLI a run continues with. A session only resumes in the CLI that owns it; an imported
 * one keeps its own CLI even when Scop is set to the other, while Scop's own tasks start over
 * when the provider changes.
 */
export function runProvider(task: Pick<Task, 'agent' | 'origin'>, setting: AgentProvider, resuming: boolean): AgentProvider {
  const own = task.agent.provider ?? 'claude'
  if (resuming && task.agent.sessionId && task.origin && own === task.origin.tool) return own
  return setting
}

/** Claude Code forks an imported session on its first Scop turn, so the original stays as it was in Claude Code. */
export const forksImported = (task: Pick<Task, 'agent' | 'origin'>) => !!task.origin && task.origin.tool === 'claude' && task.agent.sessionId === task.origin.sessionId

/* ───────── Helpers ───────── */

function parseLine(line: string): Record<string, unknown> | undefined {
  if (!line.startsWith('{')) return undefined
  try {
    const value = JSON.parse(line) as unknown
    return value && typeof value === 'object' ? (value as Record<string, unknown>) : undefined
  } catch {
    return undefined
  }
}

/** The first prompt and the most recent ones, which say what was asked and where it went. */
function keepPrompts(prompts: string[]): string[] {
  const kept = prompts.length > MAX_PROMPTS ? [prompts[0], ...prompts.slice(-(MAX_PROMPTS - 1))] : prompts
  return kept.map((p) => clip(p, PROMPT_CHARS))
}

function firstLine(text: string): string {
  const line =
    text
      .replace(/@"[^"]*"|@\/\S+/g, '')
      .split('\n')
      .find((l) => l.trim() && !HARNESS_LINE.test(l))
      ?.trim() ?? 'Untitled session'
  return clip(line.replace(/^[#>*\s-]+/, ''), 80)
}

export function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text
}

const quote = (text: string) => text.split('\n').map((line) => `> ${line}`).join('\n')

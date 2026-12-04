import type { ThreadEntry } from '@shared/types'
import type { ThreadItem, ToolEntry } from './threadModel'

/**
 * The activity feed as you read it: what the agent said to you, what it showed you and
 * what changed stay in view; the work in between (tool calls, subagents, its running
 * narration) folds into one "Worked for 12m" row per stretch.
 */
export type FeedItem =
  | { type: 'item'; key: string; item: ThreadItem }
  | { type: 'work'; key: string; items: ThreadItem[]; live: boolean }
  /** The review card: the agent handing its work over, right after the move into Review. */
  | { type: 'review'; key: string; at: string }

export interface FeedOptions {
  /** The task's agent is working now: the last stretch stays folded and shows what it's doing. */
  live: boolean
  /** An entry that must stay in view whatever it looks like (the open question). */
  keep?: string
  /** The status entry that handed the work over for review (see reviewHandover): the review card follows it. */
  review?: string
}

/**
 * The move that last put the task in a Review column, whoever made it. The
 * review card sits under that one only, so a task that went back and forth
 * shows one card, where its latest review came in.
 */
export function reviewHandover(thread: ThreadEntry[], reviewStatuses: ReadonlySet<string>): Extract<ThreadEntry, { kind: 'status' }> | undefined {
  for (let i = thread.length - 1; i >= 0; i--) {
    const entry = thread[i]
    if (entry.kind === 'status' && reviewStatuses.has(entry.to)) return entry
  }
  return undefined
}

/** An agent message long or structured enough to be a report, not a running note. */
const REPORT_LENGTH = 280

export function isReport(text: string): boolean {
  const trimmed = text.trim()
  return trimmed.length >= REPORT_LENGTH || trimmed.includes('\n')
}

/** Whether an item stays in view rather than folding into the work around it. */
function stays(item: ThreadItem, keep?: string): boolean {
  if (item.type !== 'entry') return false
  const { entry } = item
  switch (entry.kind) {
    case 'message':
      // A subagent reports to the agent that started it; its result shows under its own row.
      if (entry.agent?.parentId && entry.id !== keep) return false
      return entry.author === 'user' || entry.id === keep || !!entry.choices || !!entry.snippet || !!entry.inReview || !!entry.attachments?.length || isReport(entry.text)
    case 'event':
      return (entry.tone ?? 'neutral') !== 'neutral'
    case 'status':
    case 'screenshot':
    case 'proposal':
    case 'pr-comment':
    case 'delegate':
      return true
  }
}

const isNarration = (item: ThreadItem | undefined) => item?.type === 'entry' && item.entry.kind === 'message' && !item.entry.agent?.parentId
/** A stretch is only worth folding when it holds calls or subagents; a lone note or event shows as itself. */
const isWork = (item: ThreadItem) => item.type === 'tools' || item.type === 'subagent'

export function buildFeed(items: ThreadItem[], { live, keep, review }: FeedOptions): FeedItem[] {
  const feed: FeedItem[] = []
  let run: ThreadItem[] = []

  const flush = (last: boolean) => {
    if (!run.length) return
    // The agent's last word before something you can see is what it's telling you: it stays out.
    // While it's still working, the end of the feed is a running note and stays in the fold.
    const tail = isNarration(run.at(-1)) && !(last && live) ? run.pop() : undefined
    if (run.some(isWork)) feed.push({ type: 'work', key: `work:${run[0].key}`, items: run, live: last && live })
    else for (const item of run) feed.push({ type: 'item', key: item.key, item })
    if (tail) feed.push({ type: 'item', key: tail.key, item: tail })
    run = []
  }

  for (const item of items) {
    if (stays(item, keep)) {
      flush(false)
      feed.push({ type: 'item', key: item.key, item })
      if (review && item.key === review && item.type === 'entry') feed.push({ type: 'review', key: `review:${item.key}`, at: item.entry.createdAt })
    } else {
      run.push(item)
    }
  }
  flush(true)
  return feed
}

/* ───────── Summary ───────── */

export interface WorkSummary {
  /** "edited 4 files", "ran 12 commands"…, most telling first. */
  parts: string[]
  failed: number
  startedAt: string
  endedAt: string
  /** What it's doing now: its latest note, or the call that's running. */
  current?: string
  running: boolean
}

type Category = { key: string; one: string; many: (n: number) => string; distinct?: boolean }

const EDIT: Category = { key: 'edit', one: 'edited 1 file', many: (n) => `edited ${n} files`, distinct: true }
const COMMAND: Category = { key: 'command', one: 'ran 1 command', many: (n) => `ran ${n} commands` }
const READ: Category = { key: 'read', one: 'read 1 file', many: (n) => `read ${n} files`, distinct: true }
const SEARCH: Category = { key: 'search', one: 'searched once', many: (n) => `searched ${n} times` }
const WEB: Category = { key: 'web', one: 'opened 1 page', many: (n) => `opened ${n} pages` }
const SKILL: Category = { key: 'skill', one: 'used 1 skill', many: (n) => `used ${n} skills` }
const SIMULATOR: Category = { key: 'simulator', one: '1 simulator action', many: (n) => `${n} simulator actions` }
const OTHER: Category = { key: 'other', one: '1 other step', many: (n) => `${n} other steps` }

const CATEGORY: Record<string, Category | null> = {
  Edit: EDIT,
  MultiEdit: EDIT,
  Write: EDIT,
  NotebookEdit: EDIT,
  Bash: COMMAND,
  BashOutput: null,
  KillShell: null,
  Read: READ,
  Grep: SEARCH,
  Glob: SEARCH,
  ToolSearch: null,
  WebSearch: SEARCH,
  WebFetch: WEB,
  Skill: SKILL,
  // The subagent rows count these; the plan and hand-backs are bookkeeping.
  Task: null,
  Agent: null,
  SubagentHandback: null,
  TodoWrite: null,
  TaskStop: null,
  Monitor: null,
  ReadMcpResourceTool: null,
  ListMcpResourcesTool: null,
}

/** "mcp__claude_ai_Figma__get_metadata" → "Figma". */
function serviceOf(tool: string): string | undefined {
  const match = /^mcp__(.+?)__/.exec(tool)
  if (!match) return undefined
  const name = match[1].replace(/^claude_ai_/, '').replace(/[_-]+/g, ' ').trim()
  return name.charAt(0).toUpperCase() + name.slice(1)
}

function categoryOf(tool: string): Category | null {
  if (tool in CATEGORY) return CATEGORY[tool]
  if (/DeviceInteraction(Start|End)/.test(tool)) return null
  if (/DeviceInteraction|simulator/i.test(tool)) return SIMULATOR
  const service = serviceOf(tool)
  if (service) return { key: `mcp:${service}`, one: `1 ${service} call`, many: (n) => `${n} ${service} calls` }
  return OTHER
}

const ORDER = ['edit', 'command', 'simulator', 'read', 'search', 'web', 'subagent', 'skill']
const rank = (key: string) => {
  const index = ORDER.indexOf(key)
  return index === -1 ? (key === 'other' ? ORDER.length + 1 : ORDER.length) : index
}

/** Parts shown in the folded row; the rest are a click away. */
const MAX_PARTS = 4

export function summarizeWork(items: ThreadItem[]): WorkSummary {
  const tools: ToolEntry[] = []
  const subagents: Extract<ThreadItem, { type: 'subagent' }>[] = []
  let note: string | undefined
  const times: string[] = []
  for (const item of items) {
    if (item.type === 'tools') tools.push(...item.tools)
    else if (item.type === 'subagent') {
      subagents.push(item)
      tools.push(...item.tools)
      times.push(item.entry.createdAt)
    } else {
      times.push(item.entry.createdAt)
      if (item.entry.kind === 'message') note = item.entry.text
    }
  }
  for (const tool of tools) times.push(tool.createdAt)
  times.sort()

  const counts = new Map<string, { category: Category; count: number; seen: Set<string> }>()
  for (const tool of tools) {
    const category = categoryOf(tool.tool)
    if (!category) continue
    const bucket = counts.get(category.key) ?? { category, count: 0, seen: new Set<string>() }
    if (category.distinct) bucket.seen.add(tool.summary)
    else bucket.count++
    counts.set(category.key, bucket)
  }
  if (subagents.length) {
    const category: Category = { key: 'subagent', one: '1 subagent', many: (n) => `${n} subagents` }
    counts.set('subagent', { category, count: subagents.length, seen: new Set() })
  }
  const parts = [...counts.values()]
    .map(({ category, count, seen }) => ({ category, n: category.distinct ? seen.size : count }))
    .filter(({ n }) => n > 0)
    // "Other steps" only speaks when nothing better does.
    .filter(({ category }, _, all) => category !== OTHER || all.length === 1)
    .sort((a, b) => rank(a.category.key) - rank(b.category.key))
    .slice(0, MAX_PARTS)
    .map(({ category, n }) => (n === 1 ? category.one : category.many(n)))

  const runningTool = [...tools].reverse().find((t) => t.state === 'running')
  const runningAgent = subagents.some((s) => s.entry.state === 'running')
  return {
    parts,
    failed: tools.filter((t) => t.state === 'error').length + subagents.filter((s) => s.entry.state === 'error').length,
    startedAt: times[0],
    endedAt: times.at(-1)!,
    current: note ? firstLine(note) : runningTool?.summary,
    running: !!runningTool || runningAgent,
  }
}

const firstLine = (text: string) => text.trim().split('\n')[0]

import type { AgentEvent } from '@shared/bridge'
import type { AgentState, ID, ThreadEntry } from '@shared/types'
import { createEntry, type NewThreadEntry } from './entries'
import { MCP_SERVER_NAME, type TicketStatus } from './scop-tools'
import type { StreamContext } from './stream'
import { ReadLog, readsOfCommand } from './reads'
import { describeToolUse } from './tool-summary'
import type { AgentTranslator } from './translator'
import { explainFailure } from '@shared/fixes'

/**
 * Translates `codex exec --json` output (JSONL thread events, see @openai/codex-sdk's
 * ThreadEvent) into Scop AgentEvents, mirroring what StreamTranslator does for
 * Claude Code. Pure: ids and time come from the context.
 */

/** The parts of Codex events Scop reads. Everything is optional: it's untrusted input. */
interface CodexEvent {
  type?: string
  thread_id?: string
  item?: CodexItem
  error?: { message?: string }
  message?: string
}

interface CodexItem {
  id?: string
  type?: string
  text?: string
  command?: string
  exit_code?: number
  status?: string
  changes?: { path?: string; kind?: string }[]
  server?: string
  tool?: string
  arguments?: unknown
  error?: { message?: string }
  query?: string
  items?: { text?: string; completed?: boolean }[]
  message?: string
}

/** Statuses that mean the agent already handed the task back, so the run's end must not move it. */
const HANDED_BACK: ReadonlySet<TicketStatus> = new Set(['backlog', 'todo', 'input', 'review', 'done'])
/** Where a failed run leaves its task when the agent didn't move it. */
export const FAILED_RUN_STATUS: TicketStatus = 'backlog'

export class CodexTranslator implements AgentTranslator {
  /** Codex item id → thread entry id of its tool row. */
  private readonly tools = new Map<string, ID>()
  private lastStatus: TicketStatus | undefined
  private done = false
  private readonly readLog = new ReadLog()

  constructor(private readonly ctx: StreamContext) {}

  get finished(): boolean {
    return this.done
  }

  push(line: string): AgentEvent[] {
    const event = parse(line)
    switch (event?.type) {
      case 'thread.started':
        return event.thread_id ? [this.patch({ sessionId: event.thread_id })] : []
      case 'item.started':
      case 'item.updated':
        return event.item ? this.itemProgress(event.item) : []
      case 'item.completed':
        return event.item ? this.itemCompleted(event.item) : []
      case 'turn.completed':
        return this.succeeded()
      case 'turn.failed':
        return this.failed(event.error?.message)
      case 'error':
        return this.failed(event.message)
      default:
        return []
    }
  }

  private itemProgress(item: CodexItem): AgentEvent[] {
    switch (item.type) {
      case 'command_execution':
      case 'mcp_tool_call':
      case 'web_search':
        return this.toolStarted(item)
      case 'reasoning':
        return item.text?.trim() ? [this.patch({ activity: firstLine(item.text) })] : []
      case 'todo_list': {
        const items = item.items ?? []
        const next = items.find((step) => !step.completed)?.text
        return next ? [this.patch({ activity: `${items.filter((s) => s.completed).length}/${items.length} · ${firstLine(next)}` })] : []
      }
      default:
        return []
    }
  }

  private itemCompleted(item: CodexItem): AgentEvent[] {
    switch (item.type) {
      case 'agent_message':
        return item.text?.trim() ? [this.entry({ kind: 'message', author: 'agent', agent: this.ctx.agent, text: item.text.trim() })] : []
      case 'file_change':
        return (item.changes ?? []).map((change) => {
          const verb = change.kind === 'add' ? 'Created' : change.kind === 'delete' ? 'Deleted' : 'Edited'
          const { summary, detail } = describeToolUse('Edit', { file_path: change.path })
          return this.entry({ kind: 'tool', agent: this.ctx.agent, tool: 'file_change', summary: summary.replace(/^Edited/, verb), detail, state: item.status === 'failed' ? 'error' : 'done' })
        })
      case 'command_execution':
      case 'mcp_tool_call':
      case 'web_search': {
        const started = this.toolStarted(item)
        const entryId = item.id && this.tools.get(item.id)
        if (!entryId) return started
        const failed = item.status === 'failed' || (item.type === 'command_execution' && (item.exit_code ?? 0) !== 0)
        return [...started, this.update(entryId, { state: failed ? 'error' : 'done' })]
      }
      case 'error':
        return item.message ? [this.failureEntry(readableError(item.message))] : []
      default:
        return this.itemProgress(item)
    }
  }

  /** Adds a tool row the first time an item is seen; later updates are no-ops. */
  private toolStarted(item: CodexItem): AgentEvent[] {
    if (!item.id || this.tools.has(item.id)) return []
    if (item.type === 'mcp_tool_call' && item.server === MCP_SERVER_NAME) {
      // Scop's own tools reach the thread through the relay; only remember status moves.
      if (item.tool === 'scop_update_status') this.lastStatus = argsOf(item).category as TicketStatus
      this.tools.set(item.id, '')
      return []
    }
    const { tool, summary, detail } = describe(item)
    const entry = this.entry({ kind: 'tool', agent: this.ctx.agent, tool, summary, detail, state: 'running' })
    this.tools.set(item.id, entry.entry.id)
    const read = item.type === 'command_execution' ? this.reads(readsOfCommand(unwrapShell(item.command ?? ''), this.ctx.cwd)) : []
    return [entry, this.patch({ activity: summary }), ...read]
  }

  private succeeded(): AgentEvent[] {
    this.done = true
    const outcome: Partial<AgentState> = { finishedAt: this.ctx.now(), activity: undefined }
    const events: AgentEvent[] = [this.patch({ ...outcome, state: this.lastStatus === 'input' ? 'waiting' : 'done' })]
    if (!this.lastStatus || !HANDED_BACK.has(this.lastStatus)) events.push(this.status('review'))
    return events
  }

  private failed(message: string | undefined): AgentEvent[] {
    if (this.done) return []
    this.done = true
    const events: AgentEvent[] = [
      this.failureEntry(readableError(message) || 'Codex stopped with an error.'),
      this.patch({ state: 'error', finishedAt: this.ctx.now(), activity: undefined }),
    ]
    if (!this.lastStatus || this.lastStatus === 'active') events.push(this.status(this.ctx.failedStatus ?? FAILED_RUN_STATUS))
    return events
  }

  /** A failure in plain words, with a Sign in button when Codex needs signing in. */
  private failureEntry(message: string) {
    const { text, fix } = explainFailure(message, 'codex')
    return this.entry({ kind: 'event', text, tone: 'danger', ...(fix && { fix }) })
  }

  /** Files the agent opened that this run hasn't reported yet. */
  private reads(paths: string[]): AgentEvent[] {
    const fresh = this.readLog.fresh(paths)
    if (fresh.length === 0) return []
    const at = this.ctx.now()
    return [{ type: 'reads', taskId: this.ctx.taskId, runId: this.ctx.runId, reads: fresh.map((path) => ({ path, at })) }]
  }

  private entry(fields: NewThreadEntry) {
    const entry = createEntry(fields, this.ctx.newId(), this.ctx.now())
    return { type: 'entry', taskId: this.ctx.taskId, runId: this.ctx.runId, entry } satisfies AgentEvent
  }

  private update(entryId: ID, patch: Partial<ThreadEntry>): AgentEvent {
    return { type: 'entry-update', taskId: this.ctx.taskId, runId: this.ctx.runId, entryId, patch }
  }

  private patch(patch: Partial<AgentState>): AgentEvent {
    return { type: 'agent', taskId: this.ctx.taskId, runId: this.ctx.runId, patch }
  }

  private status(category: TicketStatus): AgentEvent {
    return { type: 'status', taskId: this.ctx.taskId, runId: this.ctx.runId, category }
  }
}

function describe(item: CodexItem): { tool: string; summary: string; detail?: string } {
  if (item.type === 'command_execution') {
    const command = unwrapShell(item.command ?? '')
    return { tool: 'Bash', ...describeToolUse('Bash', { command }) }
  }
  if (item.type === 'web_search') return { tool: 'WebSearch', ...describeToolUse('WebSearch', { query: item.query }) }
  const name = `mcp__${item.server ?? 'mcp'}__${item.tool ?? 'tool'}`
  return { tool: name, ...describeToolUse(name, argsOf(item)) }
}

/** Codex runs commands as `bash -lc '<command>'`; the row shows the command itself. */
export function unwrapShell(command: string): string {
  const match = /^(?:\S*\/)?(?:bash|zsh|sh)\s+-l?c\s+(['"])([\s\S]*)\1$/.exec(command.trim())
  return match ? match[2] : command
}

const argsOf = (item: CodexItem) => (item.arguments && typeof item.arguments === 'object' ? (item.arguments as Record<string, unknown>) : {})
const firstLine = (text: string) => text.trim().split('\n')[0].replace(/^\*\*(.+)\*\*$/, '$1').slice(0, 120)

function parse(line: string): CodexEvent | undefined {
  if (!line.trim()) return undefined
  try {
    const value: unknown = JSON.parse(line)
    return value && typeof value === 'object' ? (value as CodexEvent) : undefined
  } catch {
    return undefined
  }
}

/** Codex sometimes passes the API's error body through as the message; show its own message instead of the JSON. */
export function readableError(message: string | undefined): string {
  const text = message?.trim() ?? ''
  if (!text.startsWith('{')) return text
  try {
    const body = JSON.parse(text) as { message?: unknown; error?: { message?: unknown } }
    const inner = body.error?.message ?? body.message
    return typeof inner === 'string' && inner.trim() ? inner.trim() : text
  } catch {
    return text
  }
}

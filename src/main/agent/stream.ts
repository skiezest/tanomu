import type { AgentEvent } from '@shared/bridge'
import type { AgentRef, AgentState, ID, ISODate, ThreadEntry } from '@shared/types'
import { createEntry, type NewThreadEntry } from './entries'
import { MCP_SERVER_NAME, type TicketStatus } from './scop-tools'
import { ReadLog, readsOfToolUse } from './reads'
import { describeToolUse } from './tool-summary'
import { cleanSubagentResult } from '@shared/subagent-result'
import { modelOfSubagent, normalizeModel } from '@shared/models'
import { isLocalModel } from '@shared/local-models'
import { explainFailure, hitClaudeLimit, needsClaudeSignIn, onAccount } from '@shared/fixes'

/**
 * Translates Claude Code's `--output-format stream-json` output (one JSON message
 * per line) into Scop AgentEvents. Pure: ids and time are injected, so the same
 * input always yields the same events.
 */

export interface StreamContext {
  taskId: ID
  runId: string
  /** The run's main agent; subagents point at it (or at the subagent that spawned them). */
  agent: AgentRef
  newId: () => string
  now: () => ISODate
  /** The run's folder, to resolve relative paths the agent reads. */
  cwd?: string
  /** The model the run's main agent uses; subagents without a model of their own inherit it. */
  model?: string
  /** Where a failed run hands the task back: Review when it already has work to look at, else the Inbox. */
  failedStatus?: TicketStatus
  /** The Claude account the run is on, so a sign-in failure's button signs in that one. */
  account?: { id: ID; name: string }
}

/** The parts of stream-json messages Scop reads. Everything is optional: it's untrusted input. */
interface StreamMessage {
  type?: string
  subtype?: string
  session_id?: string
  parent_tool_use_id?: string | null
  message?: { content?: string | ContentBlock[]; model?: string }
  is_error?: boolean
  total_cost_usd?: number
  result?: string
  errors?: string[]
  /** On an assistant message Claude Code wrote itself (model "<synthetic>"): why the turn failed, such as "authentication_failed". */
  error?: string
  /** background_tasks_changed: the commands and agents still running in the background. */
  tasks?: unknown[]
}

interface ContentBlock {
  type?: string
  text?: string
  id?: string
  name?: string
  input?: Record<string, unknown>
  tool_use_id?: string
  content?: string | { type?: string; text?: string }[]
  is_error?: boolean
}

/** Claude Code's tool for spawning a subagent (renamed from Task to Agent in later versions). */
const SUBAGENT_TOOLS = new Set(['Task', 'Agent'])
const SCOP_TOOL_PREFIX = `mcp__${MCP_SERVER_NAME}__`
/** Statuses that mean the agent already handed the task back, so the run's end must not move it. */
const HANDED_BACK: ReadonlySet<TicketStatus> = new Set(['input', 'review', 'done', 'backlog', 'todo'])
const MAX_RESULT_LENGTH = 4000

export class StreamTranslator {
  /** tool_use id → thread entry id of its tool row. */
  private readonly tools = new Map<string, ID>()
  /** tool_use id of a subagent call → its thread entry and identity. */
  private readonly subagents = new Map<string, { entryId: ID; agent: AgentRef }>()
  private lastStatus: TicketStatus | undefined
  private sawResult = false
  private turnOpen = true
  private background = 0
  private readonly readLog = new ReadLog()

  constructor(private readonly ctx: StreamContext) {}

  /** Whether the run reported its final result. */
  get finished(): boolean {
    return this.sawResult
  }

  get idle(): boolean {
    return this.sawResult && !this.turnOpen && this.background === 0
  }

  push(line: string): AgentEvent[] {
    const message = parseLine(line)
    if (message?.type === 'assistant' || message?.type === 'user' || (message?.type === 'system' && message.subtype === 'init')) this.turnOpen = true
    if (message?.type === 'result') this.turnOpen = false
    if (message?.type === 'system' && message.subtype === 'background_tasks_changed') this.background = Array.isArray(message.tasks) ? message.tasks.length : 0
    switch (message?.type) {
      case 'system':
        return message.subtype === 'init' && message.session_id ? [this.patch({ sessionId: message.session_id })] : []
      case 'assistant':
        // "Not logged in · Please run /login" comes twice: as this message and as the result, which says it with a Sign in button.
        if (isFailureNotice(message)) return []
        return [...this.subagentModel(message), ...blocksOf(message).flatMap((block) => this.assistantBlock(block, this.agentFor(message.parent_tool_use_id)))]
      case 'user':
        return blocksOf(message).flatMap((block) => this.toolResult(block))
      case 'result':
        return this.result(message)
      default:
        return []
    }
  }

  private assistantBlock(block: ContentBlock, agent: AgentRef): AgentEvent[] {
    if (block.type === 'text' && block.text?.trim()) {
      return [this.entry({ kind: 'message', author: 'agent', agent, text: block.text.trim() })]
    }
    if (block.type !== 'tool_use' || !block.id || !block.name) return []
    const input = block.input ?? {}

    if (SUBAGENT_TOOLS.has(block.name)) return this.subagentStarted(block.id, input, agent)
    if (block.name.startsWith(SCOP_TOOL_PREFIX)) {
      // Scop's own tools reach the thread through the relay; only remember status moves.
      if (block.name === `${SCOP_TOOL_PREFIX}scop_update_status`) this.lastStatus = input.category as TicketStatus
      return []
    }

    const { summary, detail } = describeToolUse(block.name, input)
    const entry = this.entry({ kind: 'tool', agent, tool: block.name, summary, detail, state: 'running' })
    this.tools.set(block.id, entry.entry.id)
    return [entry, this.patch({ activity: summary }), ...this.reads(readsOfToolUse(block.name, input, this.ctx.cwd))]
  }

  private subagentStarted(toolUseId: string, input: Record<string, unknown>, parent: AgentRef): AgentEvent[] {
    const task = String(input.description ?? input.prompt ?? 'Subagent')
    const type = String(input.subagent_type ?? 'subagent')
    const ownModel = modelOfSubagent(type)
    const asked = typeof input.model === 'string' && input.model ? normalizeModel(input.model) : undefined
    // Scop's per-model subagents are general-purpose ones; the model shows beside the name.
    const agent: AgentRef = { id: toolUseId, name: ownModel ? 'general-purpose' : type, parentId: parent.id, ...((ownModel ?? asked ?? parent.model ?? this.ctx.model) && { model: ownModel ?? asked ?? parent.model ?? this.ctx.model }) }
    const entry = this.entry({ kind: 'subagent', agent, task, state: 'running' })
    this.subagents.set(toolUseId, { entryId: entry.entry.id, agent })
    return [entry, this.patch({ activity: task })]
  }

  private toolResult(block: ContentBlock): AgentEvent[] {
    if (block.type !== 'tool_result' || !block.tool_use_id) return []
    const state = block.is_error ? 'error' : 'done'

    const subagent = this.subagents.get(block.tool_use_id)
    if (subagent) {
      return [this.update(subagent.entryId, { state, finishedAt: this.ctx.now(), result: clip(cleanSubagentResult(textOf(block.content)), MAX_RESULT_LENGTH) })]
    }
    const entryId = this.tools.get(block.tool_use_id)
    return entryId ? [this.update(entryId, { state })] : []
  }

  private result(message: StreamMessage): AgentEvent[] {
    this.sawResult = true
    const finishedAt = this.ctx.now()
    const outcome: Partial<AgentState> = {
      finishedAt,
      // Claude Code prices a local model's tokens as if they were Claude's; on this Mac they cost nothing.
      costUsd: isLocalModel(this.ctx.model) ? 0 : message.total_cost_usd,
      sessionId: message.session_id,
      activity: undefined,
    }

    if (message.subtype === 'success' && !message.is_error) {
      const askedForInput = this.lastStatus === 'input'
      const events: AgentEvent[] = [this.patch({ ...outcome, state: askedForInput ? 'waiting' : 'done' })]
      if (!this.lastStatus || !HANDED_BACK.has(this.lastStatus)) events.push(this.status('review'))
      return events
    }

    const reason = message.result || message.errors?.join('\n') || `Run ended: ${message.subtype ?? 'error'}`
    // A failure Scop can fix (Claude Code isn't signed in) says so plainly, with the button that fixes it.
    const explained = onAccount(explainFailure(reason), this.ctx.account)
    const text = explained.text
    // A usage limit's Switch account… opens this task's own account picker.
    const fix = explained.fix?.kind === 'switch-account' ? { ...explained.fix, task: this.ctx.taskId } : explained.fix
    const events: AgentEvent[] = [this.entry({ kind: 'event', text, tone: 'danger', ...(fix && { fix }) }), this.patch({ ...outcome, state: 'error' })]
    // A failed run hands the task back to the Inbox, unless the agent already moved it somewhere on purpose.
    if (!this.lastStatus || this.lastStatus === 'active') events.push(this.status(this.ctx.failedStatus ?? 'backlog'))
    return events
  }

  /** A subagent's reply names the model it really ran on; correct its row when that differs from what was expected. */
  private subagentModel(message: StreamMessage): AgentEvent[] {
    const subagent = message.parent_tool_use_id ? this.subagents.get(message.parent_tool_use_id) : undefined
    const model = message.message?.model
    if (!subagent || !model || model === subagent.agent.model || model.startsWith('<')) return []
    subagent.agent = { ...subagent.agent, model }
    return [this.update(subagent.entryId, { agent: subagent.agent })]
  }

  /** The main agent, or the subagent whose tool call produced this message. */
  private agentFor(parentToolUseId: string | null | undefined): AgentRef {
    return (parentToolUseId && this.subagents.get(parentToolUseId)?.agent) || this.ctx.agent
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

/**
 * The message Claude Code writes itself when it isn't signed in or a usage limit stopped it, before failing the turn:
 * the failure says it once, with its button.
 */
function isFailureNotice(message: StreamMessage): boolean {
  if (message.message?.model !== '<synthetic>') return false
  return message.error === 'authentication_failed' || blocksOf(message).some((block) => block.type === 'text' && !!block.text && (needsClaudeSignIn(block.text) || hitClaudeLimit(block.text)))
}

function parseLine(line: string): StreamMessage | undefined {
  if (!line.trim()) return undefined
  try {
    const value: unknown = JSON.parse(line)
    return value && typeof value === 'object' ? (value as StreamMessage) : undefined
  } catch {
    return undefined // Not every line is guaranteed to be JSON (e.g. warnings); skip it.
  }
}

function blocksOf(message: StreamMessage): ContentBlock[] {
  const content = message.message?.content
  return Array.isArray(content) ? content : []
}

function textOf(content: ContentBlock['content']): string {
  if (typeof content === 'string') return content.trim()
  return (content ?? [])
    .map((part) => (part.type === 'text' ? part.text ?? '' : ''))
    .join('\n')
    .trim()
}

function clip(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value
}

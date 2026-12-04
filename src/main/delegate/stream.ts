import type { DelegateEvent } from '@shared/bridge'
import type { ID } from '@shared/types'
import { explainFailure, hitClaudeLimit, needsClaudeSignIn, onAccount } from '@shared/fixes'
import { MCP_SERVER_NAME } from '../agent/scop-tools'

/**
 * Translates the Delegate's Claude Code `stream-json` output into DelegateEvents:
 * its prose becomes reply text, its tool uses become the live activity line.
 * Tool calls themselves reach the UI through the relay, not through here. Pure.
 */

interface StreamMessage {
  type?: string
  subtype?: string
  session_id?: string
  is_error?: boolean
  result?: string
  errors?: string[]
  /** On a message Claude Code wrote itself: why the turn failed, such as "authentication_failed". */
  error?: string
  message?: { model?: string; usage?: Usage; content?: string | { type?: string; text?: string; name?: string; input?: Record<string, unknown> }[] }
}

interface Usage {
  input_tokens?: number
  cache_creation_input_tokens?: number
  cache_read_input_tokens?: number
}

const SCOP_TOOL_PREFIX = `mcp__${MCP_SERVER_NAME}__`

export class DelegateStream {
  private session: string | undefined
  private sawResult = false
  private context: number | undefined

  constructor(
    private readonly turnId: string,
    /** The project whose conversation the turn belongs to, which every event names. */
    private readonly projectId: ID,
    /** The Claude account the Delegate runs on, so a sign-in failure's button signs in that one. */
    private readonly account?: { id: ID; name: string },
  ) {}

  /** The Claude Code session to resume next turn. */
  get sessionId(): string | undefined {
    return this.session
  }

  get finished(): boolean {
    return this.sawResult
  }

  /** What the turn's last model call read, in tokens: the context the next turn resumes with (see sessions.ts). */
  get contextTokens(): number | undefined {
    return this.context
  }

  push(line: string): DelegateEvent[] {
    const message = parseLine(line)
    if (message?.session_id) this.session = message.session_id
    switch (message?.type) {
      case 'assistant': {
        const read = contextOf(message.message?.usage)
        if (read) this.context = read
        // Claude Code's own "Not logged in · Please run /login" or "You've hit your limit": the result repeats it, and the
        // reply says it with a Sign in or Switch account button.
        if (message.message?.model === '<synthetic>' && (message.error === 'authentication_failed' || blocksOf(message).some((b) => !!b.text && (needsClaudeSignIn(b.text) || hitClaudeLimit(b.text))))) return []
        return blocksOf(message).flatMap((block): DelegateEvent[] => {
          if (block.type === 'text' && block.text?.trim()) return [{ type: 'text', turnId: this.turnId, projectId: this.projectId, text: block.text.trim() }]
          if (block.type === 'tool_use' && block.name) return [{ type: 'activity', turnId: this.turnId, projectId: this.projectId, activity: describeTool(block.name, block.input ?? {}) }]
          return []
        })
      }
      case 'result': {
        this.sawResult = true
        const failed = message.subtype !== 'success' || message.is_error
        if (!failed) return [{ type: 'done', turnId: this.turnId, projectId: this.projectId, error: undefined }]
        const { text, fix } = onAccount(explainFailure(message.result || message.errors?.join('\n') || `Run ended: ${message.subtype ?? 'error'}`), this.account)
        return [{ type: 'done', turnId: this.turnId, projectId: this.projectId, error: text, ...(fix && { fix }) }]
      }
      default:
        return []
    }
  }
}

function contextOf(usage: Usage | undefined): number {
  if (!usage) return 0
  return (usage.input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0)
}

const actionVerb: Record<string, string> = {
  start: 'Starting',
  stop: 'Stopping',
  answer: 'Answering',
  approve: 'Approving',
  send_back: 'Sending back',
  delete: 'Deleting',
}

/** A one-line description of what the Delegate is doing. */
export function describeTool(name: string, input: Record<string, unknown>): string {
  const text = (key: string) => (typeof input[key] === 'string' ? (input[key] as string) : '')
  const keys = () => (Array.isArray(input.taskKeys) ? input.taskKeys.filter((k) => typeof k === 'string').join(', ') : '')
  switch (name.startsWith(SCOP_TOOL_PREFIX) ? name.slice(SCOP_TOOL_PREFIX.length) : name) {
    case 'scop_create_task':
      return text('title') ? `Creating “${text('title')}”` : 'Creating a task'
    case 'scop_get_state':
      if (text('focus') === 'sessions') return 'Looking at Claude Code and Codex sessions'
      return text('taskKey') ? `Reading ${text('taskKey')}` : 'Looking at the board'
    case 'scop_import_sessions':
      return 'Importing sessions'
    case 'scop_update_task':
      return `Updating ${keys() || 'a task'}`
    case 'scop_task_action':
      return `${actionVerb[text('action')] ?? 'Acting on'} ${keys() || 'a task'}`
    case 'scop_update_settings':
      return 'Changing settings'
    case 'scop_manage_project':
      return text('action') === 'create' ? `Creating project ${text('name')}`.trim() : 'Updating the project'
    case 'scop_manage_status':
    case 'scop_manage_label':
      return 'Updating the board'
    case 'scop_manage_map':
      return text('name') ? `Updating ${text('name')}` : 'Updating a mind map'
    case 'scop_manage_machine':
      return 'Updating machines'
    case 'scop_ask_user':
      return 'Asking you'
    case 'scop_show_snippet':
      return 'Showing you something'
    case 'scop_follow_tasks':
      return `Following ${keys() || 'tasks'}`
    case 'scop_run_command':
    case 'scop_show':
      return 'Switching views'
    case 'Read':
    case 'Grep':
    case 'Glob':
    case 'LS':
      return 'Reading the code'
    case 'Edit':
    case 'MultiEdit':
    case 'Write':
      return text('file_path') ? `Editing ${text('file_path').split('/').pop()}` : 'Editing'
    case 'Bash':
      return 'Checking the repository'
    default:
      return 'Thinking'
  }
}

function parseLine(line: string): StreamMessage | undefined {
  if (!line.trim()) return undefined
  try {
    const value: unknown = JSON.parse(line)
    return value && typeof value === 'object' ? (value as StreamMessage) : undefined
  } catch {
    return undefined
  }
}

function blocksOf(message: StreamMessage) {
  const content = message.message?.content
  return Array.isArray(content) ? content : []
}

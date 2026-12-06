import { posix } from 'node:path'
import type { EvalTokens } from '@shared/evals'
import { readsOfToolUse } from '../agent/reads'

/**
 * Reads one eval run's Claude Code output (`--output-format stream-json`, a JSON message per line): which of the
 * setup's files it opened, which files it wrote, and its result with tokens, cost, time and turns. Pure and
 * line by line, so the result card can show what the agent reads while it works. Everything is optional: the
 * lines are untrusted input.
 */

interface StreamMessage {
  type?: string
  subtype?: string
  is_error?: boolean
  result?: string
  errors?: string[]
  /** On an assistant message Claude Code wrote itself: why the turn failed, such as "authentication_failed". */
  error?: string
  total_cost_usd?: number
  duration_ms?: number
  num_turns?: number
  usage?: Usage
  message?: { content?: string | { type?: string; text?: string; name?: string; input?: Record<string, unknown> }[] }
}

interface Usage {
  input_tokens?: number
  output_tokens?: number
  cache_read_input_tokens?: number
  cache_creation_input_tokens?: number
}

/** Tools that write a file: their `file_path` (or `notebook_path`) is a file the agent made or changed. */
const WRITERS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit'])

export interface TranscriptOutcome {
  ok: boolean
  /** The agent's last message, or why the run failed. */
  text: string
  tokens?: EvalTokens
  costUsd?: number
  durationMs?: number
  turns?: number
}

export class EvalTranscript {
  /** Setup files read, in the order first read, relative to the folder. */
  readonly read: string[] = []
  /** Files written in the folder, relative to it. */
  readonly wrote: string[] = []
  outcome: TranscriptOutcome | undefined
  /** Claude Code's own failure message ("Not logged in · Please run /login"), which the result repeats. */
  private failure: string | undefined

  /**
   * @param folders the run's folder as given and as the system resolves it (/var vs /private/var on macOS)
   * @param skills skill name → its SKILL.md in the folder, so invoking a skill counts as reading it
   */
  constructor(
    private readonly folders: readonly string[],
    private readonly skills: ReadonlyMap<string, string> = new Map(),
  ) {}

  /** Takes one line; true when it added a read (worth showing at once). */
  push(line: string): boolean {
    let message: StreamMessage
    try {
      message = JSON.parse(line) as StreamMessage
    } catch {
      return false
    }
    if (message.type === 'assistant') return this.assistant(message)
    if (message.type === 'result') this.result(message)
    return false
  }

  private assistant(message: StreamMessage): boolean {
    if (message.error) this.failure = textOf(message) || message.error
    const content = message.message?.content
    if (!Array.isArray(content)) return false
    let added = false
    for (const block of content) {
      if (block.type !== 'tool_use' || !block.name || !block.input) continue
      if (WRITERS.has(block.name)) {
        const path = this.inFolder(str(block.input.file_path) ?? str(block.input.notebook_path))
        if (path && !this.wrote.includes(path)) this.wrote.push(path)
        continue
      }
      for (const read of readsOfToolUse(block.name, block.input, this.folders[0])) {
        const path = read.startsWith('skill:') ? this.skills.get(read.slice('skill:'.length)) : this.inFolder(read)
        // A file it wrote itself isn't part of the setup.
        if (path && !this.read.includes(path) && !this.wrote.includes(path)) {
          this.read.push(path)
          added = true
        }
      }
    }
    return added
  }

  private result(message: StreamMessage): void {
    const usage = message.usage
    const stats = {
      tokens: usage
        ? { input: usage.input_tokens ?? 0, output: usage.output_tokens ?? 0, cacheRead: usage.cache_read_input_tokens ?? 0, cacheWrite: usage.cache_creation_input_tokens ?? 0 }
        : undefined,
      costUsd: message.total_cost_usd,
      durationMs: message.duration_ms,
      turns: message.num_turns,
    }
    // Claude Code can report a failed turn as subtype "success" with is_error set (an API error, a refused sign-in).
    const ok = message.subtype === 'success' && !message.is_error
    const text = ok ? (message.result ?? '') : message.result || message.errors?.join('\n') || this.failure || `Run ended: ${message.subtype ?? 'error'}`
    this.outcome = { ok, text, ...stats }
  }

  /** A path inside the run's folder, relative to it; undefined for anything outside. */
  private inFolder(path: string | undefined): string | undefined {
    if (!path) return undefined
    for (const folder of this.folders) {
      const absolute = posix.isAbsolute(path) ? posix.normalize(path) : posix.join(folder, path)
      if (absolute.startsWith(`${folder}/`)) return absolute.slice(folder.length + 1)
    }
    return undefined
  }
}

function textOf(message: StreamMessage): string {
  const content = message.message?.content
  if (typeof content === 'string') return content
  return (content ?? [])
    .filter((block) => block.type === 'text' && block.text)
    .map((block) => block.text)
    .join('\n')
}

const str = (value: unknown): string | undefined => (typeof value === 'string' && value ? value : undefined)

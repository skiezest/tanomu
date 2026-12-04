import type { AgentEvent, PermissionAnswer } from '@shared/bridge'
import { optionFor, ruleLabel, type PermissionRules } from '@shared/permissions'
import type { ID, PermissionMode, PermissionOption, PermissionRequest } from '@shared/types'
import { nanoid } from 'nanoid'
import { basename, isAbsolute, join, relative } from 'node:path'
import { createEntry } from './entries'
import type { RunContext } from './relay'
import { INTERPRETERS, inside, isReadOnly, parseShell, shellRisk } from './shell'

/** The tool name of a request to drive a Mac app (scop_mac_open, see src/main/stage/tools.ts). */
export const MAC_WINDOW_TOOL = 'Mac window'

export { shellPrograms } from './shell'

/**
 * Claude Code's permission prompts, decided by Scop where it safely can and
 * brought to the user where it can't. A run starts with
 * `--permission-prompt-tool mcp__scop__scop_permission`; when Claude Code would
 * ask "may I run this?", it calls that tool instead, and Scop:
 *
 * 1. Asks anyway when the action is risky (force-push, rm -r, sudo, a write
 *    outside the task's folder…), offering Allow once or Deny, never a rule.
 * 2. Lets it through when it only reads inside the task's folder, or is an edit
 *    there in Auto mode.
 * 3. Lets it through when one of the project's standing rules covers it.
 * 4. Otherwise asks: the card moves to Needs you with Allow / Always allow … in
 *    <project> / Deny, answerable on the card, in the Delegate's inbox, by the
 *    Delegate itself, or from a notification. One question shows per task at a
 *    time; parallel subagents' requests queue behind it.
 *
 * The tool call waits (in short polls, see mcp-server.ts) until the user answers.
 */

/** What Claude Code passes to a permission prompt tool. */
export interface PermissionCall {
  tool_name: string
  input: Record<string, unknown>
  tool_use_id?: string
}

/** What Claude Code expects back, as the tool's JSON text. */
export type PermissionResult = { behavior: 'allow'; updatedInput: Record<string, unknown> } | { behavior: 'deny'; message: string }

/** Where standing rules are kept between launches. */
export interface RuleStore {
  read(): Promise<PermissionRules | null>
  write(rules: PermissionRules): Promise<void>
}

interface Pending {
  request: PermissionRequest
  taskId: ID
  projectId: ID
  runId: string
  run: RunContext
  call: PermissionCall
  rule: string[]
  /** Shown to the user (one per task at a time). */
  shown: boolean
  result?: PermissionResult
  waiters: Set<(result: PermissionResult) => void>
}

type Emit = (event: AgentEvent) => void

/** Told when a question is put to the user, so it can reach them outside the window. */
export type OnAsk = (request: PermissionRequest, run: RunContext) => void

export class PermissionBroker {
  /** In arrival order, so each task's oldest request is the one shown. */
  private readonly pending = new Map<ID, Pending>()
  private rules: PermissionRules = {}
  private readonly loaded: Promise<void>

  constructor(
    private readonly emit: Emit,
    private readonly store?: RuleStore,
    private readonly onAsk?: OnAsk,
  ) {
    this.loaded = (store?.read() ?? Promise.resolve(null)).then(
      (rules) => void (this.rules = sanitize(rules)),
      () => undefined,
    )
  }

  /**
   * Handles one poll of a permission call. The first poll (no id) decides or opens the request;
   * later polls pass its id. Resolves with the result, or with `{ pending: id }` after `waitMs` so
   * the MCP server can poll again (an HTTP request can't hang for the hours a user may take).
   */
  async poll(run: RunContext, call: PermissionCall, id: ID | undefined, waitMs = 25_000): Promise<PermissionResult | { pending: ID }> {
    await this.loaded
    let entry = id ? this.pending.get(id) : undefined
    if (!entry) {
      const verdict = decide(call, run.cwd, run.permissionMode ?? 'auto', new Set(this.rules[run.projectId] ?? []))
      if (verdict.kind === 'allow') return allow(call)
      entry = this.open(run, call, verdict)
    }
    if (entry.result) return this.finish(entry)
    const current = entry
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        current.waiters.delete(done)
        resolve({ pending: current.request.id })
      }, waitMs)
      const done = () => {
        clearTimeout(timer)
        resolve(this.finish(current))
      }
      current.waiters.add(done)
    })
  }

  answer(taskId: ID, requestId: ID, answer: PermissionAnswer): void {
    const entry = this.pending.get(requestId)
    if (!entry || entry.taskId !== taskId || entry.result) return
    const always = answer.decision === 'always' && entry.rule.length > 0
    if (always) {
      this.addRules(entry.projectId, entry.rule)
      // The new rule may answer requests already waiting, in this task or another of the project.
      for (const other of [...this.pending.values()]) {
        if (other !== entry && !other.result && other.projectId === entry.projectId && this.covered(other)) this.settle(other, allow(other.call), 'Allowed', true)
      }
    }
    this.settle(
      entry,
      answer.decision === 'deny'
        ? { behavior: 'deny', message: answer.message?.trim() ? `The user said no: ${answer.message.trim()}` : 'The user denied this. Find another way, or ask them.' }
        : allow(entry.call),
      answer.decision === 'deny' ? 'Denied' : 'Allowed',
    )
  }

  /** The request a task shows, if any (for answering from outside the window). */
  shownFor(taskId: ID): PermissionRequest | undefined {
    for (const entry of this.pending.values()) if (entry.taskId === taskId && entry.shown && !entry.result) return entry.request
    return undefined
  }

  /** A run ended: its open requests are moot. */
  dropRun(runId: string): void {
    for (const [id, entry] of this.pending) {
      if (entry.runId !== runId) continue
      this.pending.delete(id)
      if (!entry.result && entry.shown) this.emit({ type: 'agent', taskId: entry.taskId, runId, patch: { permission: undefined } })
    }
  }

  async listRules(): Promise<PermissionRules> {
    await this.loaded
    return structuredClone(this.rules)
  }

  async removeRule(projectId: ID, key: string): Promise<void> {
    await this.loaded
    const keys = (this.rules[projectId] ?? []).filter((k) => k !== key)
    if (keys.length) this.rules[projectId] = keys
    else delete this.rules[projectId]
    await this.store?.write(this.rules)
  }

  private addRules(projectId: ID, keys: string[]): void {
    this.rules[projectId] = [...new Set([...(this.rules[projectId] ?? []), ...keys])]
    void this.store?.write(this.rules).catch(() => undefined)
  }

  private covered(entry: Pending): boolean {
    return !entry.request.risk && entry.rule.length > 0 && entry.rule.every((key) => this.rules[entry.projectId]?.includes(key))
  }

  private open(run: RunContext, call: PermissionCall, verdict: Extract<Verdict, { kind: 'ask' }>): Pending {
    const options: PermissionOption[] = verdict.risk
      ? [{ label: 'Allow once', decision: 'allow' }, { label: 'Deny', decision: 'deny' }]
      : [{ label: 'Allow', decision: 'allow' }, { label: alwaysLabel(verdict.rule, run.projectKey ?? 'this project'), decision: 'always' }, { label: 'Deny', decision: 'deny' }]
    const request: PermissionRequest = { id: nanoid(), tool: call.tool_name, summary: summarize(call, run.cwd), options, ...(verdict.risk && { risk: verdict.risk }) }
    const entry: Pending = { request, taskId: run.taskId, projectId: run.projectId, runId: run.runId, run, call, rule: verdict.risk ? [] : verdict.rule, shown: false, waiters: new Set() }
    this.pending.set(request.id, entry)
    if (!this.shownFor(run.taskId)) this.show(entry)
    else this.refreshQueue(run.taskId)
    return entry
  }

  /** Puts a request in front of the user: the question in the thread, the card in Needs you. */
  private show(entry: Pending): void {
    entry.shown = true
    const { run, call, request } = entry
    const text = questionText(call, request, run.cwd)
    this.emit({ type: 'entry', taskId: run.taskId, runId: run.runId, entry: createEntry({ kind: 'message', author: 'agent', agent: run.agent, text }, nanoid(), new Date().toISOString()) })
    this.emit({ type: 'agent', taskId: run.taskId, runId: run.runId, patch: { state: 'waiting', permission: this.withQueue(request), activity: 'Waiting for you' } })
    this.emit({ type: 'status', taskId: run.taskId, runId: run.runId, category: 'input' })
    this.onAsk?.(request, run)
  }

  private settle(entry: Pending, result: PermissionResult, activity: string, byRule = false): void {
    entry.result = result
    const { taskId, runId } = entry
    if (byRule && entry.shown) {
      this.emit({ type: 'entry', taskId, runId, entry: createEntry({ kind: 'event', text: `Allowed by the rule you just added: \`${entry.request.summary}\``, tone: 'neutral' }, nanoid(), new Date().toISOString()) })
    }
    for (const waiter of entry.waiters) waiter(result)
    if (!entry.shown) return this.refreshQueue(taskId)
    entry.shown = false
    const next = [...this.pending.values()].find((other) => other.taskId === taskId && !other.result && other !== entry)
    if (next) return this.show(next)
    this.emit({ type: 'agent', taskId, runId, patch: { state: 'running', permission: undefined, activity } })
    this.emit({ type: 'status', taskId, runId, category: 'active' })
  }

  private refreshQueue(taskId: ID): void {
    const shown = [...this.pending.values()].find((e) => e.taskId === taskId && e.shown && !e.result)
    if (shown) this.emit({ type: 'agent', taskId, runId: shown.runId, patch: { permission: this.withQueue(shown.request) } })
  }

  private withQueue(request: PermissionRequest): PermissionRequest {
    const entry = this.pending.get(request.id)
    const queued = entry ? [...this.pending.values()].filter((e) => e.taskId === entry.taskId && !e.result && e !== entry).length : 0
    const { queued: _previous, ...rest } = request
    return queued ? { ...rest, queued } : rest
  }

  private finish(entry: Pending): PermissionResult {
    this.pending.delete(entry.request.id)
    return entry.result!
  }
}

function sanitize(rules: PermissionRules | null): PermissionRules {
  if (!rules || typeof rules !== 'object') return {}
  return Object.fromEntries(
    Object.entries(rules)
      .filter(([, keys]) => Array.isArray(keys))
      .map(([id, keys]) => [id, keys.filter((key) => typeof key === 'string')]),
  )
}

const allow = (call: PermissionCall): PermissionResult => ({ behavior: 'allow', updatedInput: call.input })

const command = (call: PermissionCall) => (typeof call.input.command === 'string' ? call.input.command : '')
const filePath = (call: PermissionCall) =>
  typeof call.input.file_path === 'string' ? call.input.file_path : typeof call.input.notebook_path === 'string' ? call.input.notebook_path : typeof call.input.path === 'string' ? call.input.path : ''

/** Tools that only change files: "Always allow" on one covers them all (inside the task's folder). */
const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit'])
/** Tools that only read files. */
const READ_TOOLS = new Set(['Read', 'Glob', 'Grep', 'LS', 'NotebookRead'])

/** A path as the user reads it: relative to the task's folder when it is inside it. */
export function displayPath(path: string, cwd?: string): string {
  if (!path || !cwd || !isAbsolute(path)) return path
  const rel = relative(cwd, path)
  return rel && !rel.startsWith('..') && !isAbsolute(rel) ? rel : rel === '' ? '.' : path
}

const insideCwd = (path: string, cwd?: string) => !!path && !!cwd && inside(isAbsolute(path) ? path : join(cwd, path), cwd)

/** One line for the card. */
export function summarize(call: PermissionCall, cwd?: string): string {
  if (call.tool_name === 'Bash') return command(call).split('\n')[0].slice(0, 200)
  if (call.tool_name === MAC_WINDOW_TOOL) return `Control ${String(call.input.app ?? 'an app')}`
  const file = filePath(call)
  if (file) return `${call.tool_name} ${displayPath(file, cwd)}`
  if (typeof call.input.url === 'string') return `${call.tool_name} ${call.input.url}`
  return call.tool_name
}

export type Verdict = { kind: 'allow'; why: 'safe' | 'rule' } | { kind: 'ask'; rule: string[]; risk?: string }

/** What Scop does with a permission prompt, before anyone is asked. Pure. */
export function decide(call: PermissionCall, cwd: string, mode: PermissionMode, rules: ReadonlySet<string>): Verdict {
  const risk = riskOf(call, cwd)
  const rule = ruleFor(call, cwd)
  if (risk) return { kind: 'ask', rule, risk }
  if (isSafe(call, cwd, mode)) return { kind: 'allow', why: 'safe' }
  if (rule.length && rule.every((key) => rules.has(key))) return { kind: 'allow', why: 'rule' }
  return { kind: 'ask', rule }
}

function isSafe(call: PermissionCall, cwd: string, mode: PermissionMode): boolean {
  if (READ_TOOLS.has(call.tool_name)) return insideCwd(filePath(call) || cwd, cwd)
  if (call.tool_name === 'Bash') return isReadOnly(command(call), cwd)
  if (EDIT_TOOLS.has(call.tool_name)) return mode === 'auto' && insideCwd(filePath(call), cwd)
  return false
}

function riskOf(call: PermissionCall, cwd: string): string | undefined {
  if (call.tool_name === 'Bash') return shellRisk(command(call), cwd)
  if (EDIT_TOOLS.has(call.tool_name) && !insideCwd(filePath(call), cwd)) return 'Changes a file outside the task’s folder'
  return undefined
}

/**
 * What "Always allow" covers. For a shell command, the programs it runs (`git`, `npm`,
 * `./hello.sh`, including those in `$(…)`), unless one of them runs arbitrary code
 * (`python3`, `bash -c`, `xargs`): then that exact command. For an edit inside the
 * task's folder, all edits there. For a Mac window, its app. For other tools, the tool itself (WebFetch…).
 */
export function ruleFor(call: PermissionCall, cwd?: string): string[] {
  if (call.tool_name === MAC_WINDOW_TOOL) return [`mac:${String(call.input.app ?? '')}`]
  if (call.tool_name === 'Bash') {
    const programs = [...new Set(parseShell(command(call)).map((c) => c.words[0]))]
    const exact = !programs.length || programs.some((program) => INTERPRETERS.has(basename(program)))
    return exact ? [`exact:${command(call).trim()}`] : programs.map((program) => `bash:${program}`)
  }
  if (EDIT_TOOLS.has(call.tool_name) && insideCwd(filePath(call), cwd)) return ['edits']
  return [`tool:${call.tool_name}`]
}

function alwaysLabel(rule: string[], project: string): string {
  if (rule[0] === 'edits') return `Always allow edits in ${project}`
  if (rule[0]?.startsWith('exact:')) return `Always allow this command in ${project}`
  return `Always allow ${rule.map((key) => ruleLabel(key).replace(/ commands$/, '')).join(', ')} in ${project}`
}

/** The question on the task, numbered so the card, the thread and the Delegate offer one-key answers. */
export function questionText(call: PermissionCall, request: Pick<PermissionRequest, 'options' | 'risk'>, cwd?: string): string {
  const file = displayPath(filePath(call), cwd)
  const url = typeof call.input.url === 'string' ? call.input.url : ''
  const what =
    call.tool_name === 'Bash'
      ? `May I run this?\n\n\`\`\`sh\n${command(call)}\n\`\`\``
      : call.tool_name === MAC_WINDOW_TOOL
        ? macQuestion(call)
        : `May I use ${call.tool_name}${file ? ` on \`${file}\`` : url ? ` on ${url}` : ''}?`
  const description = typeof call.input.description === 'string' && call.input.description.trim() ? `\n\n${call.input.description.trim()}` : ''
  const risk = request.risk ? `\n\n**Careful:** ${request.risk}.` : ''
  const options = (request.options ?? []).map((option, i) => `${i + 1}. ${option.label}`).join('\n')
  return `${what}${description}${risk}\n\n${options}`
}

/** The question for driving a Mac app's window: what the agent gets to do there. */
function macQuestion(call: PermissionCall): string {
  const app = String(call.input.app ?? 'this app')
  const title = typeof call.input.title === 'string' && call.input.title.trim() ? ` (“${call.input.title.trim()}”)` : ''
  return `May I control **${app}**${title} on this Mac? I'd see that window and click and type in it; you watch it on the Stage and can take over or stop me at any time.`
}

/** The thread line for an answer given outside the window (a notification). */
export function answerLabel(request: PermissionRequest, answer: PermissionAnswer): string {
  return optionFor(request, answer.decision)?.label ?? (answer.decision === 'deny' ? 'Deny' : 'Allow')
}

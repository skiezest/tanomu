import type { AgentEvent } from '@shared/bridge'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { nanoid } from 'nanoid'
import { createEntry } from './entries'
import type { TicketStatus } from './scop-tools'
import type { AgentTranslator } from './translator'
import type { Fix } from '@shared/fixes'

export interface ProcessSpec {
  command: string
  args: string[]
  /** Written to stdin, then stdin is closed, unless the CLI takes messages (`messages`). */
  stdin: string
  /** Encodes a message for a CLI that reads them from stdin while it runs; stdin then stays open until it is idle. */
  messages?: (text: string) => string
  cwd: string
  env: NodeJS.ProcessEnv
}

export interface RunOptions {
  taskId: string
  runId: string
  process: ProcessSpec
  translator: AgentTranslator
  emit: (event: AgentEvent) => void
  /** Explains a failure to start (e.g. the binary is missing), with the fix when Scop has one (install it). */
  describeSpawnError: (error: NodeJS.ErrnoException) => string | { text: string; fix?: Fix }
  /** Where the task goes when the run fails before reporting (defaults to the Inbox). */
  failedStatus?: TicketStatus
  /** Sees every line of the CLI's output first (plan limits read Claude Code's rate_limit_event from it). */
  observe?: (line: string) => void
  /** The agent finished its turn and nothing is left running (a CLI that takes messages only). */
  onTurnEnd?: () => void
  onExit: () => void
}

export interface RunHandle {
  readonly runId: string
  /** The CLI's process id, while it has one. */
  readonly pid: number | undefined
  /**
   * Holds the agent's own move to Review or Done until the run ends, so the card doesn't land there while the agent
   * is still working. `undefined` drops a held move (the agent moved the card elsewhere since). False once stopping.
   */
  holdFinish(event: Extract<AgentEvent, { type: 'status' }> | undefined): boolean
  /** The CLI takes messages while it runs (Claude Code does, Codex doesn't). */
  readonly takesMessages: boolean
  /** Between turns: the agent finished its last one and nothing it started is still going. */
  readonly idle: boolean
  /** Hands the running agent a message. False when it can't take one any more (start a new run instead). */
  send(text: string): boolean
  /** Interrupts the run (SIGINT, then SIGKILL) and resolves once it has exited. */
  stop(): Promise<void>
}

/** An idle run with open input is closed after this long, unless a message arrives first. */
const IDLE_CLOSE_MS = 1500

/** How long the agent CLI gets to wind down after SIGINT. */
const STOP_GRACE_MS = 3000
const STDERR_TAIL_CHARS = 4000

/** Runs one agent CLI process (Claude Code or Codex), streaming its translated output as AgentEvents. */
export function startRun(options: RunOptions): RunHandle {
  const { taskId, runId, translator, emit } = options
  const { command, args, stdin, cwd, env } = options.process

  // Its own process group, so Stop can end what it started too (a dev server, a shell holding its output open).
  const child = spawn(command, args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'], detached: true })
  let stderrTail = ''
  let spawnError: NodeJS.ErrnoException | undefined
  let stopping = false
  let closed = false
  const alive = () => child.exitCode === null && child.signalCode === null && !spawnError
  /** Ends the CLI and everything in its group, then lets go of its output so the run settles even if something still held it. */
  const killGroup = () => {
    try {
      if (child.pid) process.kill(-child.pid, 'SIGKILL')
    } catch {
      // The group is already gone.
    }
    if (alive()) child.kill('SIGKILL')
    child.stdout.destroy()
    child.stderr.destroy()
  }

  const { messages } = options.process
  let inputOpen = !!messages
  /** A message went in and its turn hasn't started yet: not idle, whatever the last turn said. */
  let awaitingTurn = false
  let idleClose: NodeJS.Timeout | undefined
  const closeInput = () => {
    inputOpen = false
    child.stdin.end()
  }

  child.stdin.on('error', () => undefined) // The process may exit before reading its prompt.
  if (messages) child.stdin.write(messages(stdin))
  else child.stdin.end(stdin)
  const hold = new ResultHold()
  let heldFinish: Extract<AgentEvent, { type: 'status' }> | undefined
  let saidWaiting = false
  createInterface({ input: child.stdout }).on('line', (line) => {
    options.observe?.(line)
    const events = translator.push(line)
    if (stopping) return events.flatMap(asStopped).forEach(emit)
    hold.take(events).forEach(emit)
    // A result came in but background commands or agents are still going: the run isn't over, however long they take.
    if (!hold.holding) saidWaiting = false
    else if (!translator.idle && !saidWaiting && translator.idle !== undefined) {
      saidWaiting = true
      emit({ type: 'agent', taskId, runId, patch: { activity: 'Waiting for background work' } })
    }
    // Once nothing is left to do, close the input so the CLI exits and the run settles.
    clearTimeout(idleClose)
    if (!translator.idle) awaitingTurn = false
    if (inputOpen && translator.idle && !awaitingTurn) {
      idleClose = setTimeout(closeInput, IDLE_CLOSE_MS)
      options.onTurnEnd?.()
    }
  })
  child.stderr.on('data', (chunk: Buffer) => {
    stderrTail = (stderrTail + chunk.toString('utf8')).slice(-STDERR_TAIL_CHARS)
  })
  child.on('error', (error) => {
    spawnError = error
  })

  const exited = new Promise<void>((resolve) => {
    child.on('close', (code) => {
      closed = true
      clearTimeout(idleClose)
      inputOpen = false
      if (!stopping) hold.flush().forEach(emit)
      if (!stopping && heldFinish) emit(heldFinish)
      if (stopping) {
        emit({ type: 'agent', taskId, runId, patch: { state: 'stopped', finishedAt: now(), activity: undefined } })
      } else if (!translator.finished) {
        const described = spawnError ? options.describeSpawnError(spawnError) : stderrTail.trim() || `The agent exited with code ${code}.`
        const { text, fix } = typeof described === 'string' ? { text: described, fix: undefined } : described
        emit({ type: 'entry', taskId, runId, entry: createEntry({ kind: 'event', text, tone: 'danger', ...(fix && { fix }) }, nanoid(), now()) })
        emit({ type: 'agent', taskId, runId, patch: { state: 'error', finishedAt: now(), activity: undefined } })
        // It never got going: hand the task back (to Review if it already has work there).
        emit({ type: 'status', taskId, runId, category: options.failedStatus ?? 'backlog' })
      }
      options.onExit()
      resolve()
    })
  })

  return {
    runId,
    pid: child.pid,
    takesMessages: !!messages,
    get idle() {
      return inputOpen && !stopping && !awaitingTurn && !!translator.idle
    },
    holdFinish(event) {
      if (stopping || !alive()) return false
      heldFinish = event
      return true
    },
    send(text) {
      if (!messages || !inputOpen || stopping || child.exitCode !== null || child.signalCode !== null) return false
      clearTimeout(idleClose)
      awaitingTurn = true
      child.stdin.write(messages(text))
      emit({ type: 'agent', taskId, runId, patch: { state: 'running', finishedAt: undefined } })
      return true
    },
    stop() {
      if (closed || stopping || spawnError) return exited
      stopping = true
      // SIGINT lets the CLI save its session and end its own tools; whatever is left after the grace period is killed.
      // A CLI that already exited while something it started still holds its output is cleaned up at once.
      if (alive()) child.kill('SIGINT')
      const forceKill = setTimeout(killGroup, alive() ? STOP_GRACE_MS : 0)
      void exited.then(() => clearTimeout(forceKill))
      return exited
    },
  }
}

const isFinal = (event: AgentEvent) =>
  event.type === 'agent' && (event.patch.state === 'done' || event.patch.state === 'waiting' || event.patch.state === 'error')

/**
 * Holds a result's "finished" events (done, the move to Review, a failure) until the CLI exits, so a run that is
 * still waiting on background work doesn't read as finished. If work resumes, the held events are dropped.
 */
export class ResultHold {
  private held: AgentEvent[] = []

  get holding(): boolean {
    return this.held.length > 0
  }

  /** The events to emit now. */
  take(events: AgentEvent[]): AgentEvent[] {
    if (events.some(isFinal)) {
      const now: AgentEvent[] = []
      for (const event of events) {
        if (event.type !== 'agent' || !isFinal(event)) continue
        const { state: _state, finishedAt: _finishedAt, activity: _activity, ...rest } = event.patch
        if (Object.keys(rest).length) now.push({ ...event, patch: rest })
      }
      this.held = events
      return now
    }
    if (events.length) this.held = []
    return events
  }

  flush(): AgentEvent[] {
    const held = this.held
    this.held = []
    return held
  }
}

/**
 * Claude Code answers SIGINT with an error result, which would mark the task Failed and send it to the Inbox. A run
 * Scop stopped (the user, or Scop quitting) is stopped, not failed: keep the task where it is, and its cost.
 */
export function asStopped(event: AgentEvent): AgentEvent[] {
  if (event.type === 'status') return []
  if (event.type === 'entry' && event.entry.kind === 'event' && event.entry.tone === 'danger') return []
  if (event.type === 'agent' && event.patch.state) {
    const { state: _state, finishedAt: _finishedAt, ...rest } = event.patch
    return Object.keys(rest).length ? [{ ...event, patch: rest }] : []
  }
  return [event]
}

function now(): string {
  return new Date().toISOString()
}

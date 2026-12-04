import { randomBytes } from 'node:crypto'
import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { PrCommentRef } from '@shared/pull-requests'
import type { AgentRef, ID, PermissionMode, Status } from '@shared/types'
import type { RunMap } from './context'
import type { RelayResponse, ScopToolCall, ToolReply } from './scop-tools'

/** What a relayed tool call needs to know about the run it came from. */
export interface RunContext {
  taskId: ID
  runId: string
  projectId: ID
  cwd: string
  agent: AgentRef
  simulatorUdid?: string
  /** The task's linked mind maps, for scop_propose_note. */
  maps?: RunMap[]
  /** The board's columns, and the one the task is in as far as this run knows (it moves it through checkpoints). */
  columns?: Status[]
  statusId?: ID
  /** The task's PR comments the agent may answer with scop_pr_reply. */
  prComments?: PrCommentRef[]
  /** This run wrote the review brief, or was already asked once to (so it is never stuck on it). */
  briefWritten?: boolean
  briefAsked?: boolean
  /** A turn of the review conversation (AgentRunRequest.inReview): the card stays in Review. */
  inReview?: boolean
  /** The project skips review (AgentRunRequest.skipReview): finishing needs no brief, and Scop approves the task itself. */
  skipReview?: boolean
  /** The run's permission mode, and how its task and project read to the user (SCP-12, SCP). */
  permissionMode?: PermissionMode
  taskKey?: string
  taskTitle?: string
  projectKey?: string
  /** Messages this run sent its project's Delegate, and whether one is still waiting on the answer (delegate-tasks.ts). */
  delegateMessages?: { sent: number; waiting: boolean }
}

const MAX_BODY_BYTES = 1024 * 1024

/**
 * A localhost HTTP endpoint for the Scop MCP server. Each run gets its own bearer
 * token, which both authenticates the call and says which run it belongs to.
 * Task agents relay ticket tools with a RunContext; the Delegate relays its board
 * tools with its own context and call type.
 */
export class Relay<Context = RunContext, Call = ScopToolCall> {
  private readonly runs = new Map<string, Context>()
  private listening: Promise<string> | undefined
  private server: Server | undefined

  /** `handle` answers with text, or text plus an image (a screenshot the agent should see). */
  constructor(private readonly handle: (call: Call, run: Context) => Promise<string | ToolReply>) {}

  async register(run: Context): Promise<{ url: string; token: string }> {
    const url = await (this.listening ??= this.listen())
    const token = randomBytes(24).toString('hex')
    this.runs.set(token, run)
    return { url, token }
  }

  unregister(token: string): void {
    this.runs.delete(token)
  }

  close(): void {
    this.server?.close()
  }

  private listen(): Promise<string> {
    const server = createServer((request, response) => {
      void this.respond(request).then(({ status, body }) => {
        response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body))
      })
    })
    this.server = server
    return new Promise((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}/call`))
    })
  }

  private async respond(request: IncomingMessage): Promise<{ status: number; body: RelayResponse }> {
    const token = request.headers.authorization?.replace(/^Bearer /, '')
    const run = token ? this.runs.get(token) : undefined
    if (request.method !== 'POST' || !run) return { status: 401, body: { ok: false, text: 'This Tanomu run has ended.' } }

    try {
      const call = JSON.parse(await readBody(request)) as Call
      const reply = await this.handle(call, run)
      return { status: 200, body: typeof reply === 'string' ? { ok: true, text: reply } : { ok: true, ...reply } }
    } catch (error) {
      return { status: 200, body: { ok: false, text: (error as Error).message } }
    }
  }
}

async function readBody(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length
    if (size > MAX_BODY_BYTES) throw new Error('Request too large')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks).toString('utf8')
}

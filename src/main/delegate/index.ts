import { claudeAiToolServer } from '@shared/connectors'
import { delegateFallbackModel, delegateRunSettings } from '@shared/lean-runs'
import { resolveModel } from '@shared/models'
import { activeAccount } from '@shared/accounts'
import { isLocalModel, localRunEnv, withLocalEnv } from '@shared/local-models'
import { findLocalModel } from '../agent/local-models'
import { runEffort } from '@shared/effort'
import { PEER_TOOL_TIMEOUT_MS, peerEffort } from '@shared/delegate-peers'
import { DELEGATE_SCOPE } from '@shared/product'
import type { DelegateEvent, DelegateToolCall, DelegateToolResult } from '@shared/bridge'
import type { ID } from '@shared/types'
import type { TaskMessage } from '@shared/delegate-tasks'
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdir, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { createInterface } from 'node:readline'
import { BrowserWindow, Notification, dialog } from 'electron'
import { nanoid } from 'nanoid'
import { resolveClaude } from '../agent/claude-path'
import { claudeEnv } from '../agent/claude-runtime'
import { accountEnv } from '../agent/accounts'
import { scopMcpConfig } from '../agent'
import { claudeArgs, effortEnv, notFoundMessage, readRunSetup } from '../agent/claude-cli'
import { explainFailure, onAccount } from '@shared/fixes'
import { Relay } from '../agent/relay'
import { agentEnv } from '../agent/shell-env'
import { attachmentPath } from '../files/attachments'
import { runConnectors, writeRunConfig } from '../connectors'
import type { AreaHandlers } from '../ipc-contract'
import { userDataPath } from '../paths'
import type { WorkspaceStore } from '../workspace'
import { resolveFolders, type FolderDeps } from './folders'
import { delegateRunPolicy } from './policy'
import { buildDelegatePrompt, delegateSystemPrompt, projectsBlock } from './prompt'
import { sessionToResume, type DelegateSession } from './sessions'
import { LatestStarts } from './starts'
import { DelegateStream } from './stream'

/** A tool call the UI never answers (window closed or reloaded) fails instead of hanging the turn. */
const TOOL_TIMEOUT_MS = 60_000
const STOP_GRACE_MS = 3000
const STDERR_TAIL_CHARS = 4000

interface Turn {
  id: string
  child: ChildProcess
  stopping: boolean
  exited: Promise<void>
}

/**
 * Runs each project's Delegate: one Claude Code conversation per project, resumed
 * turn after turn, whose MCP tools act on the board. Projects' turns run side by
 * side, so telling one project's news never cuts off another's reply. The renderer
 * owns the board, so each tool call is sent to it as a `tool-call` event and the
 * turn waits for `respond`.
 */
export function createDelegateService(workspace: WorkspaceStore, emit: (event: DelegateEvent) => void, observeClaudeLine?: (line: string, account: string) => void) {
  const sessions = new Map<ID, DelegateSession>()
  /** The turn in flight, by project. */
  const turns = new Map<ID, Turn>()
  const pending = new Map<string, (result: DelegateToolResult) => void>()
  const starts = new LatestStarts<ID>()
  const relay = new Relay<{ turnId: string; projectId: ID }, DelegateToolCall>((call, context) => forward(call, context))

  /** Checks the call's folders on disk, then hands it to the UI; resolves with the text the Delegate sees. */
  async function forward(original: DelegateToolCall, { turnId, projectId }: { turnId: string; projectId: ID }): Promise<string> {
    const checked = await resolveFolders(original, folderDeps)
    if (!checked.ok) throw new Error(checked.text)
    const { call } = checked
    const callId = nanoid()
    return new Promise((resolve, reject) => {
      // Messaging another Delegate waits for its whole answer.
      const timeout = call.tool === 'message_delegate' ? PEER_TOOL_TIMEOUT_MS : TOOL_TIMEOUT_MS
      const timer = setTimeout(() => settle({ ok: false, text: 'Tanomu did not respond to the tool call.' }), timeout)
      const settle = (result: DelegateToolResult) => {
        clearTimeout(timer)
        pending.delete(callId)
        if (result.ok) resolve(result.text)
        else reject(new Error(result.text))
      }
      pending.set(callId, settle)
      emit({ type: 'tool-call', turnId, projectId, callId, call })
    })
  }

  async function stop(projectId: ID): Promise<void> {
    starts.cancel(projectId)
    await stopTurn(projectId)
  }

  async function stopTurn(projectId: ID): Promise<void> {
    const turn = turns.get(projectId)
    if (!turn) return
    const { child, exited } = turn
    if (child.exitCode === null && child.signalCode === null) {
      turn.stopping = true
      child.kill('SIGINT')
      const forceKill = setTimeout(() => child.kill('SIGKILL'), STOP_GRACE_MS)
      void exited.then(() => clearTimeout(forceKill))
    }
    await exited
  }

  const handlers: AreaHandlers<'delegate'> = {
    async send(request) {
      const { projectId, turnId } = request
      // Claimed before any await, so two sends for one project can't both start a process.
      const latest = starts.claim(projectId)
      await stopTurn(projectId)
      const settings = workspace.settings()
      // Small jobs run in the project's folder; with no folder the Delegate works read-only.
      const projectFolder = await existingFolder(request.projects.find((p) => p.id === projectId)?.repoPath)
      const cwd = projectFolder ?? userDataPath('delegate')
      await mkdir(cwd, { recursive: true })
      // The Delegate runs on the active account, like new work: picking another one moves it there from its next turn.
      const account = activeAccount(settings)
      // Past the cache's hour or past FRESH_AT_TOKENS, a fresh session costs less than resuming (sessions.ts). A
      // session on another account isn't in this one's folder: a fresh one starts, with the recent messages replayed.
      const saved = sessionToResume(sessions.get(projectId), cwd, Date.now(), account.id)
      const sessionId = saved?.id
      const resumed = sessionId !== undefined
      // Answering another Delegate or a task never edits files: work it hands over becomes a ticket the user sees.
      const answering = !!(request.peer || request.task)
      const policy = delegateRunPolicy(projectFolder, { peer: answering, scope: DELEGATE_SCOPE })
      const { url, token } = await relay.register({ turnId, projectId })
      // The project's connectors that read and file things (Linear, Sentry, Notion…) and its claude.ai ones (Slack…):
      // nobody can answer a prompt here, so their tools are allowed. The account's other claude.ai connectors stay out.
      const projectConnectors = await runConnectors('delegate', projectId)
      const connectors = projectConnectors.servers
      const connectorFile = await writeRunConfig(`delegate-${turnId}`, connectors)

      // Its own pick, else Sonnet 5.5 (cheaper than Settings' model unless that is cheaper still). Effort: its own level, else Settings', else High.
      const model = resolveModel('claude', settings.delegateModel, delegateFallbackModel(settings.model))
      // On a local model the Delegate runs in the same Claude Code, pointed at its runtime.
      const local = model && isLocalModel(model) ? await findLocalModel(model, settings.localModels) : undefined
      if (local && 'problem' in local) {
        relay.unregister(token)
        connectorFile.remove()
        projectConnectors.release()
        emit({ type: 'done', turnId, projectId, error: `${local.problem} Pick another model in the Delegate's model menu.` })
        return
      }
      const chosen = runEffort(model ?? '', settings.delegateEffort, settings.effort)
      // An answer to another Delegate or a task is a lookup, so it thinks less: every exchange stays cheap.
      const effort = answering ? runEffort(model ?? '', peerEffort(chosen)) : chosen
      const claude = await resolveClaude(settings.claudePath)
      const cloudEnv = await accountEnv(account.id, effortEnv(claudeEnv(claude, await agentEnv()), effort))
      const env = local ? withLocalEnv(cloudEnv, localRunEnv(local.url, local.model)) : cloudEnv
      // Like a task run, without the user's plugins and claude.ai's extras, and without Claude Code's bundled skills (SCP-87).
      const found = await readRunSetup(env, cwd, model ?? '')
      const args = claudeArgs({
        systemPrompt: delegateSystemPrompt(DELEGATE_SCOPE),
        mcpConfig: scopMcpConfig(url, token, 'delegate'),
        mcpConfigFile: connectorFile.path,
        allowedServers: [...Object.keys(connectors), ...projectConnectors.claudeAi.use.map(claudeAiToolServer)],
        settings: delegateRunSettings(found, projectConnectors.claudeAi),
        permissionMode: policy.permissionMode,
        model: local ? local.model.name : model,
        effort,
        resumeSessionId: sessionId,
        disallowedTools: policy.disallowedTools,
      })
      const toolArgs = policy.allowedTools.length ? ['--allowedTools', ...policy.allowedTools] : []
      if (!latest()) {
        // A newer send or a stop came in while this one was getting ready: it never runs.
        relay.unregister(token)
        connectorFile.remove()
        projectConnectors.release()
        emit({ type: 'done', turnId, projectId })
        return
      }
      const child = spawn(claude, [...args, ...toolArgs], { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] })
      const stream = new DelegateStream(turnId, projectId, account)
      let stderrTail = ''
      let spawnError: NodeJS.ErrnoException | undefined

      child.stdin?.on('error', () => undefined)
      const projects = projectsBlock(request, DELEGATE_SCOPE)
      child.stdin?.end(buildDelegatePrompt(request, resumed, (a) => attachmentPath(a.url) ?? a.url, projectFolder, saved?.projects, DELEGATE_SCOPE))
      createInterface({ input: child.stdout! }).on('line', (line) => {
        observeClaudeLine?.(line, account.id)
        stream.push(line).forEach(emit)
      })
      child.stderr?.on('data', (chunk: Buffer) => {
        stderrTail = (stderrTail + chunk.toString('utf8')).slice(-STDERR_TAIL_CHARS)
      })
      child.on('error', (error) => {
        spawnError = error
      })

      const current: Turn = {
        id: turnId,
        child,
        stopping: false,
        exited: new Promise((resolve) => {
          child.on('close', (code) => {
            relay.unregister(token)
            connectorFile.remove()
            projectConnectors.release()
            // A session that can't be resumed (expired, deleted) is dropped so the next turn starts fresh.
            const next = resumed && !stream.finished && !current.stopping ? undefined : (stream.sessionId ?? sessionId)
            if (next) sessions.set(projectId, { id: next, cwd, account: account.id, endedAt: Date.now(), contextTokens: stream.contextTokens, projects })
            else sessions.delete(projectId)
            if (current.stopping) emit({ type: 'done', turnId, projectId })
            else if (!stream.finished) {
              const missing = spawnError?.code === 'ENOENT'
              const error = spawnError ? (missing ? notFoundMessage(settings.claudePath) : spawnError.message) : stderrTail.trim() || `Claude Code exited with code ${code}.`
              // Missing with the default setting: Scop installs its own copy, one click under the reply.
              const fix = missing && !settings.claudePath.includes('/') ? ({ kind: 'claude-install' } as const) : onAccount(explainFailure(error), account).fix
              emit({ type: 'done', turnId, projectId, error, ...(fix && { fix }) })
            }
            if (turns.get(projectId) === current) turns.delete(projectId)
            resolve()
          })
        }),
      }
      turns.set(projectId, current)
      emit({ type: 'activity', turnId, projectId, activity: 'Thinking' })
    },
    async respond(callId, result) {
      pending.get(callId)?.(result)
    },
    stop,
    async reset(projectId) {
      await stop(projectId)
      sessions.delete(projectId)
    },
    async notify({ title, body, projectId }) {
      if (!Notification.isSupported()) return
      if (BrowserWindow.getAllWindows().some((window) => window.isFocused())) return
      const notification = new Notification({ title, body })
      notification.on('click', () => {
        const window = BrowserWindow.getAllWindows()[0]
        if (!window) return
        if (window.isMinimized()) window.restore()
        window.show()
        window.focus()
        emit({ type: 'reveal', projectId })
      })
      notification.show()
    },
  }

  /**
   * A task's agent messaged its project's Delegate (src/shared/delegate-tasks.ts). The UI owns the
   * conversations, so it wakes the Delegate and answers with `respond`; this waits for that, like
   * a message to another Delegate. Never throws: a failure is the result.
   */
  function askFromTask(projectId: ID, message: TaskMessage): Promise<DelegateToolResult> {
    if (!BrowserWindow.getAllWindows().length) return Promise.resolve({ ok: false, text: 'Tanomu’s window is closed, so the Delegate can’t be woken right now. Carry on, and put the message in your final note.' })
    const callId = nanoid()
    return new Promise((resolve) => {
      const timer = setTimeout(() => settle({ ok: false, text: 'Tanomu did not pass the message on in time.' }), PEER_TOOL_TIMEOUT_MS)
      const settle = (result: DelegateToolResult) => {
        clearTimeout(timer)
        pending.delete(callId)
        resolve(result)
      }
      pending.set(callId, settle)
      emit({ type: 'task-message', projectId, callId, message })
    })
  }

  return {
    handlers,
    askFromTask,
    get busy() {
      return turns.size > 0
    },
    async shutdown() {
      starts.cancelAll()
      await Promise.all([...turns.keys()].map(stop))
      relay.close()
    },
  }
}

const folderDeps: FolderDeps = {
  home: homedir(),
  isDirectory: async (path) => (await stat(path).catch(() => undefined))?.isDirectory() ?? false,
  async pick() {
    const options: Electron.OpenDialogOptions = { properties: ['openDirectory', 'createDirectory'], message: 'Choose the project’s folder' }
    const window = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
    const result = window ? await dialog.showOpenDialog(window, options) : await dialog.showOpenDialog(options)
    return result.canceled ? undefined : result.filePaths[0]
  },
}

async function existingFolder(path: string | undefined): Promise<string | undefined> {
  return path && (await folderDeps.isDirectory(path)) ? path : undefined
}

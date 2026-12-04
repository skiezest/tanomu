import { placeOnBoard } from '@shared/columns'
import { DEFAULT_CLAUDE_MODEL, resolveModel } from '@shared/models'
import { isLocalModel, localRunEnv, localRunNotes, withLocalEnv } from '@shared/local-models'
import { leanRun } from '@shared/lean-runs'
import { runEffort } from '@shared/effort'
import { codexRunEffort } from '@shared/codex-effort'
import type { AgentEvent, AgentRunRequest, DelegateToolResult } from '@shared/bridge'
import type { AgentProvider, AgentRef, ID } from '@shared/types'
import { forksImported, runProvider } from '@shared/sessions'
import { MAIN_ACCOUNT_ID, activeAccount, resolveAccount, type AccountRef } from '@shared/accounts'
import { access } from 'node:fs/promises'
import { join } from 'node:path'
import { nanoid } from 'nanoid'
import { resolveClaude } from './claude-path'
import { claudeEnv } from './claude-runtime'
import { attachmentPath } from '../files/attachments'
import { run } from '../exec'
import { JsonFile } from '../json-file'
import { refreshClaudeAi, runConnectorNames, runConnectors, writeRunConfig } from '../connectors'
import { userDataPath } from '../paths'
import type { AreaHandlers } from '../ipc-contract'
import type { WorkspaceStore } from '../workspace'
import { checkClaude, claudeArgs, claudeMessage, claudePermission, effortEnv, installClaudeCode, isOnClaudeAi, notFoundMessage, readRunSetup, signInClaude } from './claude-cli'
import { accountEnv, accountHome, accountStatus, removeAccount, signInAccount } from './accounts'
import { carrySession, ownClaudeHome } from './account-homes'
import { artifactEnv, hasArtifactLink, needsArtifacts } from './artifacts'
import { findLocalModel, localModels, pullOllamaModel, startLocalRuntime } from './local-models'
import { readCodexCatalog } from './codex-catalog'
import { connectorKey, connectorNames, mergeFollowUp, restartEvent, restartPrompt, restartReply, type RestartCause, type RunConnectorNames } from './session-restart'
import { checkCodex, codexArgs, codexNotFoundMessage, codexPrompt, resolveCodex } from './codex-cli'
import { CodexTranslator } from './codex-stream'
import { annotateReads, indexNotes, planContext, type RunMap } from './context'
import { materializeNotes, scratchDirFor } from './note-files'
import { buildSystemPrompt, buildUserPrompt, repoNote, type RepoFiles } from './prompt'
import { Relay, type RunContext } from './relay'
import { startRun, type RunHandle } from './runner'
import { RunLedger } from './run-ledger'
import { LaunchCancelled, Launches, type Launch } from './launches'
import type { TicketStatus } from './scop-tools'
import { MCP_SERVER_NAME, PERMISSION_PENDING, PERMISSION_TOOL, RELAY_ENV, type McpMode } from './scop-tools'
import type { PermissionRules } from '@shared/permissions'
import { createEntry } from './entries'
import { notifyPermission, withdrawNotification } from './permission-notify'
import { PermissionBroker, answerLabel } from './permissions'
import { agentEnv } from './shell-env'
import { StreamTranslator } from './stream'
import { handleTicketTool, prCommentRefs } from './ticket-tools'
import { messageDelegate } from './delegate-messages'
import type { TaskMessage } from '@shared/delegate-tasks'
import { openMacWindow } from '../stage/tools'

/** A permission question can wait hours for the user; Claude Code must not time the tool call out first. */
const PERMISSION_WAIT_MS = String(24 * 60 * 60_000)

const ORPHAN_GRACE_MS = 3000

const MAIN_AGENTS: Record<AgentProvider, AgentRef> = { claude: { id: 'claude', name: 'Claude' }, codex: { id: 'codex', name: 'Codex' } }

/** Built next to the main bundle (see electron.vite.config.ts). */
const MCP_SERVER_SCRIPT = join(import.meta.dirname, 'mcp-server.js')

/**
 * Runs an agent CLI (Claude Code, or OpenAI's Codex) for tasks, one process per task at a time. Starting or
 * following up on a task that's already running interrupts the current run first.
 */
/** What the plan limits need from runs: Claude Code's stream lines, and which runs are going. */
export interface RunObservers {
  /** `account`: the Claude account the run is on. */
  observeClaudeLine(line: string, account: string): void
  runChanged(provider: AgentProvider, started: boolean): void
}

/** What runs reach outside the agent service: the project's Delegate, which task agents can message. */
export interface AgentLinks {
  askDelegate?(projectId: ID, message: TaskMessage): Promise<DelegateToolResult>
}

export function createAgentService(workspace: WorkspaceStore, emit: (event: AgentEvent) => void, observers?: RunObservers, links?: AgentLinks) {
  const runs = new Map<ID, RunHandle>()
  /** Runs still launching: the task shows as running, but its CLI hasn't started yet (see launches.ts). */
  const launches = new Launches()
  /** Claude runs started without the Artifact tool: a follow-up linking an artifact restarts them with it (see artifacts.ts). */
  const withoutArtifacts = new Set<string>()
  /** What each live run was started with, so it can restart itself into the same session (see session-restart.ts). */
  const live = new Map<string, { request: AgentRunRequest; context: RunContext; connectors: RunConnectorNames; sessionId?: string }>()
  /** Runs that restart when their turn ends: the agent asked to, or the user wrote after changing the project's connectors. */
  const restarts = new Map<string, RestartCause>()
  const ledger = new RunLedger(new JsonFile(userDataPath('agent-runs.json')))
  const permissions: PermissionBroker = new PermissionBroker(emit, new JsonFile<PermissionRules>(userDataPath('permission-rules.json')), (request, run) =>
    notifyPermission(request, run, (answer) => {
      if (permissions.shownFor(run.taskId)?.id !== request.id) return
      emit({ type: 'entry', taskId: run.taskId, runId: run.runId, entry: createEntry({ kind: 'message', author: 'user', text: `${answerLabel(request, answer)} (from a notification)` }, nanoid(), new Date().toISOString()) })
      permissions.answer(run.taskId, request.id, answer)
    }),
  )
  /** The agent's own status moves. Review and Done wait for its run to end; any other move replaces a waiting one. */
  const ticketEmit = (event: AgentEvent) => {
    const live = runs.get(event.taskId)
    if (event.type === 'status' && live?.runId === event.runId) {
      const finishing = event.category === 'review' || event.category === 'done'
      if (live.holdFinish(finishing ? event : undefined) && finishing) return
    }
    emit(event)
  }
  /** The board's steps as they are now: one the user edited, moved or deleted since the run started applies to it too. */
  const followBoard = (run: RunContext): RunContext => {
    const live = workspace.columns(run.projectId)
    if (!live?.length) return run
    run.statusId = placeOnBoard(live, run.columns ?? live, run.statusId)
    run.columns = live
    return run
  }
  const relay = new Relay(async (call, run) => {
    // Driving a Mac app needs the user's yes for that app first, through the same questions as any permission.
    if (call.tool === 'scop_mac_open') return openMacWindow(call, run, (permission, requestId) => permissions.poll(run, permission, requestId))
    if (call.tool === 'scop_restart_session') {
      if (!live.has(run.runId)) return 'This run has already ended.'
      restarts.set(run.runId, { ...restarts.get(run.runId), reason: call.args.reason })
      // A connector just connected on claude.ai is only known once the account's list is read again: start on it while the turn ends.
      if (run.agent.id === 'claude') void refreshClaudeAi(workspace.settings().claudePath)
      return restartReply()
    }
    // A message to the project's Delegate waits for its answer (see delegate-messages.ts).
    if (call.tool === 'scop_message_delegate') {
      if (!links?.askDelegate) throw new Error('The Delegate can’t be reached from here.')
      return messageDelegate(call.args.message, run, { ask: links.askDelegate, emit, newId: nanoid, now: () => new Date().toISOString() })
    }
    if (call.tool !== 'scop_permission') return handleTicketTool(call, followBoard(run), ticketEmit)
    const { requestId, ...permission } = call.args
    const result = await permissions.poll(run, permission, requestId)
    return 'pending' in result ? `${PERMISSION_PENDING}${result.pending}` : JSON.stringify(result)
  })

  /**
   * The Artifact tool needs Claude Code signed in with a claude.ai account. When it isn't, Scop opens
   * Anthropic's sign-in page and the run waits for it, so the agent can read the link once it starts.
   */
  async function signInForArtifacts(taskId: ID, runId: string, claudePath: string): Promise<void> {
    emit({ type: 'agent', taskId, runId, patch: { activity: 'Signing in to claude.ai' } })
    emit({ type: 'entry', taskId, runId, entry: createEntry({ kind: 'event', text: 'Reading claude.ai artifacts needs Claude Code signed in with your Claude account. Tanomu opened the sign-in page.', tone: 'neutral' }, nanoid(), new Date().toISOString()) })
    const check = await signInClaude(claudePath)
    emit({ type: 'agent', taskId, runId, patch: { activity: 'Starting' } })
    if (!check.ready) emit({ type: 'entry', taskId, runId, entry: createEntry({ kind: 'event', text: `Sign-in didn’t finish, so the agent may not be able to read the artifact. ${check.problem ?? ''}`.trim(), tone: 'warning' }, nanoid(), new Date().toISOString()) })
  }

  /**
   * Restarts a run into the same session: the CLI is stopped and a new run resumes its conversation with the
   * task's connectors and settings as they are now. Only between turns, so no work is cut off.
   */
  async function restart(runId: string, cause: RestartCause): Promise<{ runId: string }> {
    const started = live.get(runId)
    if (!started) throw new Error('That run has already ended.')
    restarts.delete(runId)
    const { request, context, sessionId } = started
    const base = cause.followUp ?? request
    const provider: AgentProvider = context.agent.id === 'codex' ? 'codex' : 'claude'
    const task = { ...base.task, statusId: context.statusId ?? base.task.statusId, agent: { ...base.task.agent, sessionId: sessionId ?? base.task.agent.sessionId, provider } }
    emit({ type: 'entry', taskId: task.id, runId, entry: createEntry({ kind: 'event', text: restartEvent(cause.reason), tone: 'neutral' }, nanoid(), new Date().toISOString()) })
    // A launch from here on, so a Stop while the old CLI ends or the connectors are read calls the new run off.
    const pending = launches.begin(task.id)
    let prompt: string
    try {
      // Stopped first, so the run doesn't settle as finished while the account's connectors are read.
      const handle = runs.get(task.id)
      if (handle?.runId === runId) await pending.step(handle.stop())
      emit({ type: 'agent', taskId: task.id, runId, patch: { state: 'running', finishedAt: undefined, activity: 'Restarting its session' } })
      if (provider === 'claude') await pending.step(refreshClaudeAi(workspace.settings().claudePath, true).catch(() => undefined))
      const connectors = await pending.step(runConnectorNames(task.projectId, workspace.addOns(task.projectId) === 'all'))
      const note = restartPrompt(cause.reason, connectorNames(connectors))
      prompt = cause.followUp ? `${note}\n\n---\n\nThe user wrote:\n\n${cause.followUp.prompt}` : note
    } catch (error) {
      launches.end(task.id, pending)
      // Stopped while restarting: the stop already reported the task stopped.
      if (error instanceof LaunchCancelled) return { runId: '' }
      throw error
    }
    return launch({ ...base, task, prompt, attachments: cause.followUp?.attachments ?? [], columns: workspace.columns(task.projectId) ?? base.columns }, true, pending)
  }

  /** `begun` is the launch a restart already began; any other launch begins its own. */
  async function launch(request: AgentRunRequest, resume: boolean, begun?: Launch): Promise<{ runId: string }> {
    const { task } = request
    const cwd = request.cwd || task.workspace.worktree?.path || task.workspace.cwd
    if (!cwd) {
      if (begun) launches.end(task.id, begun)
      throw new Error('This task has no folder to work in. Set a repository for the project or pick a folder.')
    }
    // Registered before the first await, so a Stop that comes while it launches finds it.
    const pending = begun ?? launches.begin(task.id)
    try {
      return await launchRun(request, resume, cwd, pending)
    } catch (error) {
      // Stopped before its CLI started: the stop already reported the task stopped.
      if (error instanceof LaunchCancelled) return { runId: '' }
      throw error
    } finally {
      launches.end(task.id, pending)
    }
  }

  async function launchRun(request: AgentRunRequest, resume: boolean, cwd: string, pending: Launch): Promise<{ runId: string }> {
    const { task } = request
    const step = <T,>(work: Promise<T> | T) => pending.step(work)
    // A new run replaces the current one, and any restart it was waiting for: the new run has the current connectors.
    const previous = runs.get(task.id)
    if (previous) restarts.delete(previous.runId)
    await step(previous?.stop())

    const runId = nanoid()
    const settings = workspace.settings()
    const taskKey = `${workspace.projectKey(task.projectId) ?? 'TASK'}-${task.number}`
    // An imported session carries on in the CLI it came from (see runProvider).
    const providerName = runProvider(task, settings.provider, resume)
    const agent = MAIN_AGENTS[providerName]
    // Linked notes become files the agent opens, so the task can show which it read.
    const maps = planContext(request, cwd, scratchDirFor(task.id))
    await step(materializeNotes(task.id, maps).catch(() => undefined))
    const notes = indexNotes(maps)
    const context: RunContext = {
      taskId: task.id,
      runId,
      projectId: task.projectId,
      cwd,
      agent,
      simulatorUdid: task.workspace.simulator?.udid,
      maps,
      columns: request.columns,
      statusId: task.statusId,
      prComments: prCommentRefs(task),
      permissionMode: settings.permissionMode,
      taskKey,
      taskTitle: task.title,
      projectKey: workspace.projectKey(task.projectId),
      inReview: request.inReview,
      skipReview: !!request.skipReview,
    }
    const { url, token } = await relay.register(context)
    pending.onCancel(() => relay.unregister(token))
    await step(undefined)

    const claudeModel = resolveModel('claude', task.model, settings.model) ?? DEFAULT_CLAUDE_MODEL
    const runModel = providerName === 'codex' ? resolveModel('codex', task.model, settings.codexModel) : claudeModel
    // Claude runs on the task's account (see shared/accounts.ts); Codex has its own sign-in, and a local model needs none.
    const account: AccountRef | undefined = providerName === 'claude' && !isLocalModel(claudeModel) ? pick(resolveAccount(task, workspace.project(task.projectId), settings).account) : undefined
    const lastAccount = task.agent.account
    emit({ type: 'agent', taskId: task.id, runId, patch: { state: 'running', provider: providerName, model: runModel, runId, startedAt: new Date().toISOString(), finishedAt: undefined, activity: 'Starting', ...(account && { account }) } })
    if (account && lastAccount && lastAccount.id !== account.id) {
      emit({ type: 'entry', taskId: task.id, runId, entry: createEntry({ kind: 'event', text: `Switched from ${lastAccount.name} to ${account.name}. The conversation carries on.` }, nanoid(), new Date().toISOString()) })
    }
    // A turn of the review conversation happens where the card is: it doesn't go back to Working.
    if (!request.inReview) emit({ type: 'status', taskId: task.id, runId, category: 'active' })
    // A failed review round goes back to Review, where its diff and comments are, not to the Inbox.
    const failedStatus: TicketStatus = request.inReview || task.review?.comments.length ? 'review' : 'backlog'
    const note = (text: string, tone: 'neutral' | 'warning' | 'danger') => emit({ type: 'entry', taskId: task.id, runId, entry: createEntry({ kind: 'event', text, tone }, nanoid(), new Date().toISOString()) })

    // A local model runs in the same Claude Code, pointed at its runtime: check the runtime has it, and say what it can't do.
    const local = providerName === 'claude' && isLocalModel(claudeModel) ? await step(findLocalModel(claudeModel, settings.localModels)) : undefined
    if (local && 'problem' in local) {
      note(local.problem, 'danger')
      emit({ type: 'agent', taskId: task.id, runId, patch: { state: 'error', finishedAt: new Date().toISOString(), activity: undefined } })
      emit({ type: 'status', taskId: task.id, runId, category: failedStatus })
      relay.unregister(token)
      return { runId }
    }
    for (const limit of local ? localRunNotes(local.model) : []) note(limit.text, limit.tone)

    const claudeCommand = providerName === 'codex' ? '' : await step(resolveClaude(settings.claudePath))
    // A Claude run gets the task's own effort, else Settings', else High (Claude Code's --effort).
    const effort = providerName === 'codex' ? undefined : runEffort(claudeModel, task.effort, settings.effort)
    // A Codex run gets the task's own, else Settings' Codex effort, as a level its model takes; else nothing, so Codex keeps its own.
    const codexModel = resolveModel('codex', task.model, settings.codexModel)
    const codexEffort = providerName === 'codex' ? codexRunEffort(await step(readCodexCatalog()), codexModel, task.effort, settings.codexEffort) : undefined
    const baseEnv = claudeEnv(claudeCommand, await step(agentEnv()))
    // From here on Claude Code reads the task's account's folder (its sign-in, settings and claude.ai connectors). Making
    // the folder first links it to Main's conversations (see account-homes.ts).
    const shellEnv = await step(accountEnv(account?.id ?? MAIN_ACCOUNT_ID, baseEnv))
    // The Artifact tool costs ~13K tokens a call, so only a task with a claude.ai artifact link to read gets it.
    const artifacts = providerName === 'claude' && !local && needsArtifacts(task, request.prompt)
    if (artifacts && (await step(isOnClaudeAi(claudeCommand, shellEnv))) === false) await step(signInForArtifacts(task.id, runId, settings.claudePath))
    // The connectors the task's project uses, and no others. In Ask and Auto their tools go through the task's permission card like any other.
    const taskConnectors = await runConnectors('task', task.projectId)
    pending.onCancel(() => taskConnectors.release())
    await step(undefined)
    const connectors = taskConnectors.servers
    // Only what the task needs rides on its calls, its project's claude.ai connectors included: see shared/lean-runs.ts.
    const lean = providerName === 'codex' ? undefined : leanRun(await step(readRunSetup(shellEnv, cwd, claudeModel)), { ...settings, addOns: workspace.addOns(task.projectId), claudeAi: taskConnectors.claudeAi }, claudeModel)
    const systemPrompt = buildSystemPrompt(taskKey, request, maps, repoNote(providerName, await step(repoFiles(cwd))), local ? claudeModel : lean?.subagentModel)
    const userPrompt = buildUserPrompt(request, (attachment) => attachmentPath(attachment.url) ?? attachment.url)
    const mcp = scopMcpConfig(url, token)
    const connectorFile = await writeRunConfig(runId, providerName === 'codex' ? {} : connectors)
    pending.onCancel(() => connectorFile.remove())
    await step(undefined)
    // Sessions don't carry across providers: switching provider starts a fresh conversation.
    const sameProvider = (task.agent.provider ?? 'claude') === providerName
    const resumeSessionId = resume && sameProvider ? task.agent.sessionId : undefined
    const forkSession = !!resumeSessionId && forksImported(task)
    const translatorContext = { taskId: task.id, runId, agent, cwd, failedStatus, newId: nanoid, now: () => new Date().toISOString() }

    const provider =
      providerName === 'codex'
        ? {
            command: await step(resolveCodex(settings.codexPath)),
            args: codexArgs({ mcpServer: mcp.mcpServers[MCP_SERVER_NAME], connectors, permissionMode: settings.permissionMode, model: codexModel, effort: codexEffort, resumeSessionId }),
            stdin: codexPrompt(systemPrompt, userPrompt),
            translator: new CodexTranslator(translatorContext),
            notFound: () => ({ text: codexNotFoundMessage(settings.codexPath), fix: isBareCommand(settings.codexPath) ? ({ kind: 'codex-install' } as const) : undefined }),
          }
        : {
            command: claudeCommand,
            args: claudeArgs({ systemPrompt, artifacts, mcpConfig: mcp, mcpConfigFile: connectorFile.path, ...claudePermission(settings.permissionMode, PERMISSION_TOOL), model: local ? local.model.name : claudeModel, effort, agents: lean?.agents, settings: lean?.settings, compactWindow: lean?.compactWindow, resumeSessionId, forkSession, addDirs: outside(cwd, maps), messages: true }),
            stdin: userPrompt,
            messages: claudeMessage,
            translator: new StreamTranslator({ ...translatorContext, model: claudeModel, account }),
            notFound: () => ({ text: notFoundMessage(settings.claudePath), fix: isBareCommand(settings.claudePath) ? ({ kind: 'claude-install' } as const) : undefined }),
          }

    // On another account than last time: make sure the conversation is reachable from its folder (copied only if not).
    if (account && resumeSessionId && (lastAccount?.id ?? MAIN_ACCOUNT_ID) !== account.id) {
      const homes = [ownClaudeHome(baseEnv), ...(lastAccount ? [accountHome(lastAccount.id, baseEnv)] : [])]
      await carrySession(resumeSessionId, accountHome(account.id, baseEnv), homes).catch(() => false)
    }

    const runEnv = (env: NodeJS.ProcessEnv) => (local ? withLocalEnv(env, localRunEnv(local.url, local.model)) : env)
    const handle = startRun({
      taskId: task.id,
      runId,
      process: { command: provider.command, args: provider.args, stdin: provider.stdin, messages: 'messages' in provider ? provider.messages : undefined, cwd, env: { ...runEnv(effortEnv(providerName === 'codex' ? claudeEnv(provider.command, await step(agentEnv())) : artifactEnv(shellEnv, artifacts), effort)), ...lean?.env, MCP_TOOL_TIMEOUT: PERMISSION_WAIT_MS } },
      translator: provider.translator,
      emit: (event) => {
        if (event.type === 'agent' && event.patch.sessionId) {
          ledger.session(task.id, runId, event.patch.sessionId)
          const started = live.get(runId)
          if (started) started.sessionId = event.patch.sessionId
        }
        emit(event.type === 'reads' ? { ...event, reads: annotateReads(event.reads, notes) } : event)
      },
      failedStatus,
      // Each account's plan limits move with the runs on it.
      observe: providerName === 'claude' && !local && observers ? (line) => observers.observeClaudeLine(line, account?.id ?? MAIN_ACCOUNT_ID) : undefined,
      describeSpawnError: (error) => (error.code === 'ENOENT' ? provider.notFound() : error.message),
      onTurnEnd() {
        const cause = restarts.get(runId)
        if (cause) void restart(runId, cause).catch((error: unknown) => restartFailed(task.id, runId, error))
      },
      onExit() {
        // A CLI that doesn't take messages ends with its turn: the restart it asked for happens now.
        const cause = restarts.get(runId)
        if (cause) void restart(runId, cause).catch((error: unknown) => restartFailed(task.id, runId, error))
        live.delete(runId)
        observers?.runChanged(providerName, false)
        ledger.end(task.id, runId)
        withoutArtifacts.delete(runId)
        relay.unregister(token)
        connectorFile.remove()
        taskConnectors.release()
        permissions.dropRun(runId)
        if (runs.get(task.id) === handle) runs.delete(task.id)
      },
    })
    runs.set(task.id, handle)
    observers?.runChanged(providerName, true)
    const keepAll = workspace.addOns(task.projectId) === 'all'
    live.set(runId, { request, context, connectors: { servers: Object.keys(connectors), claudeAi: providerName === 'codex' ? [] : keepAll ? taskConnectors.claudeAi.all : taskConnectors.claudeAi.use } })
    if (providerName === 'claude' && !local && !artifacts) withoutArtifacts.add(runId)
    ledger.begin({ taskId: task.id, runId, provider: providerName, sessionId: resumeSessionId, startedAt: new Date().toISOString(), pid: handle.pid })
    return { runId }
  }

  /** Settings' Connection row and the guide check the account new work runs on. */
  const withActiveAccount = (env: NodeJS.ProcessEnv) => accountEnv(activeAccount(workspace.settings()).id, env)
  const claudeBaseEnv = async () => claudeEnv(await resolveClaude(workspace.settings().claudePath), await agentEnv())

  const handlers: AreaHandlers<'agent'> = {
    start: (request) => launch(request, false),
    // A running agent takes the message as is; its session and background work carry on.
    async send(request) {
      const current = runs.get(request.task.id)
      const text = buildUserPrompt(request, (attachment) => attachmentPath(attachment.url) ?? attachment.url)
      // A live run's tools are fixed: one without Artifact resumes its session in a run that has it to read the link.
      const needsRestart = !!current && withoutArtifacts.has(current.runId) && hasArtifactLink(request.prompt)
      // A run restarting when its turn ends takes the message into the new run; so does one whose project's connectors
      // changed since it started, so the message goes to a run that has them.
      const pending = current && !needsRestart ? restarts.get(current.runId) : undefined
      const stale = !!current && !pending && !needsRestart && current.takesMessages && (await connectorsChanged(current.runId))
      if (current && (pending || stale)) {
        const cause: RestartCause = { ...pending, followUp: mergeFollowUp(pending?.followUp, request) }
        if (current.idle) return restart(current.runId, cause)
        restarts.set(current.runId, cause)
        return { runId: current.runId }
      }
      if (!needsRestart && current?.send(text)) return { runId: current.runId }
      return launch(request, true)
    },
    async stop(taskId) {
      launches.cancel(taskId)
      const run = runs.get(taskId)
      // A run waiting to restart doesn't: Stop wins over the restart.
      if (run) restarts.delete(run.runId)
      // A live run reports itself stopped once its CLI has exited.
      if (run) return run.stop()
      // Nothing alive: a launch or restart just called off, or a run lost to a crash. Settle the task so Stop never leaves it working.
      emit({ type: 'agent', taskId, runId: '', patch: { state: 'stopped', finishedAt: new Date().toISOString(), activity: undefined, permission: undefined } })
    },
    codexCatalog: () => readCodexCatalog(),
    check: (provider) => {
      const settings = workspace.settings()
      return (provider ?? settings.provider) === 'codex' ? checkCodex(settings.codexPath) : checkClaude(settings.claudePath, withActiveAccount)
    },
    async answerPermission(taskId, requestId, answer) {
      withdrawNotification(requestId)
      permissions.answer(taskId, requestId, answer)
    },
    permissionRules: () => permissions.listRules(),
    removePermissionRule: (projectId, key) => permissions.removeRule(projectId, key),
    installClaude: () => installClaudeCode(workspace.settings().claudePath, withActiveAccount),
    signInClaude: () => signInClaude(workspace.settings().claudePath, withActiveAccount),
    accountStatus: async (id) => accountStatus(await resolveClaude(workspace.settings().claudePath), id, await claudeBaseEnv()),
    signInAccount: async (id) => signInAccount(await resolveClaude(workspace.settings().claudePath), id, await claudeBaseEnv()),
    removeAccount: async (id) => removeAccount(await resolveClaude(workspace.settings().claudePath), id, await claudeBaseEnv()),
    localModels: () => localModels(workspace.settings().localModels),
    startLocalRuntime: (runtime) => startLocalRuntime(runtime, workspace.settings().localModels),
    pullLocalModel: (name) => pullOllamaModel(name, workspace.settings().localModels),
    async interrupted(shownRunning) {
      const recorded = await ledger.takeInterrupted()
      await Promise.all(recorded.map((entry) => endOrphan(entry.pid)))
      const known = new Set(recorded.map((entry) => entry.taskId))
      const unrecorded = shownRunning.filter((taskId) => !known.has(taskId) && !runs.has(taskId)).map((taskId) => ({ taskId }))
      return [...recorded, ...unrecorded]
    },
  }

  /** Whether the connectors a run of its task would get now differ from the ones this live run started with. */
  async function connectorsChanged(runId: string): Promise<boolean> {
    const started = live.get(runId)
    if (!started) return false
    const projectId = started.request.task.projectId
    const now = await runConnectorNames(projectId, workspace.addOns(projectId) === 'all').catch(() => undefined)
    if (!now) return false
    if (started.context.agent.id === 'codex') now.claudeAi = []
    return connectorKey(now) !== connectorKey(started.connectors)
  }

  function restartFailed(taskId: ID, runId: string, error: unknown): void {
    const message = error instanceof Error ? error.message : String(error)
    emit({ type: 'entry', taskId, runId, entry: createEntry({ kind: 'event', text: `Couldn’t restart the agent’s session. ${message}`, tone: 'danger' }, nanoid(), new Date().toISOString()) })
    // Its session is saved: the task offers Resume like any stopped run.
    if (!runs.has(taskId)) emit({ type: 'agent', taskId, runId, patch: { state: 'stopped', finishedAt: new Date().toISOString(), activity: undefined } })
  }

  return {
    handlers,
    /** Whether any agent is still running (the app waits for them before quitting). */
    get busy() {
      return runs.size > 0 || launches.size > 0
    },
    /** The tasks whose agent runs or is launching now (the disk clean-up leaves their folders alone). */
    get running(): ID[] {
      return [...new Set([...runs.keys(), ...launches.taskIds])]
    },
    async shutdown() {
      launches.cancelAll()
      // Quitting stops every run; none restarts. Scop resumes them after it opens again.
      restarts.clear()
      await ledger.quit()
      await Promise.all([...runs.values()].map((run) => run.stop()))
      relay.close()
    },
  }
}

/**
 * A CLI that outlived a force-quit Scop would keep working on the same session as the resumed run. Only a process
 * that is still an agent CLI is ended, since the pid may have been reused.
 */
async function endOrphan(pid: number | undefined): Promise<void> {
  if (!pid) return
  const command = await run('ps', ['-o', 'command=', '-p', String(pid)]).catch(() => '')
  if (!/\b(claude|codex)\b/.test(command)) return
  const alive = () => {
    try {
      process.kill(pid, 0)
      return true
    } catch {
      return false
    }
  }
  try {
    process.kill(pid, 'SIGINT')
  } catch {
    return
  }
  // Let it save its session before the resumed run reads it.
  for (let waited = 0; alive() && waited < ORPHAN_GRACE_MS; waited += 100) await new Promise((resolve) => setTimeout(resolve, 100))
  if (alive()) {
    try {
      process.kill(pid, 'SIGKILL')
    } catch {
      // Exited just now.
    }
  }
}

async function repoFiles(cwd: string): Promise<RepoFiles> {
  const has = (path: string) => access(join(cwd, path)).then(() => true, () => false)
  const [claudeMd, agentsMd, claudeSkills, agentsSkills] = await Promise.all([has('CLAUDE.md'), has('AGENTS.md'), has('.claude/skills'), has('.agents/skills')])
  return { claudeMd, agentsMd, claudeSkills, agentsSkills }
}

const pick = ({ id, name }: AccountRef): AccountRef => ({ id, name })

/** Map folders outside the run's folder, which Claude Code must be allowed to read. */
function outside(cwd: string, maps: readonly RunMap[]): string[] {
  return [...new Set(maps.map((map) => map.dir).filter((dir) => dir !== cwd && !dir.startsWith(`${cwd}/`)))]
}

/** Claude Code launches the Scop MCP server with Electron's own Node, so users need no separate Node install. */
export function scopMcpConfig(relayUrl: string, token: string, mode: McpMode = 'ticket') {
  return {
    mcpServers: {
      [MCP_SERVER_NAME]: {
        command: process.execPath,
        args: [MCP_SERVER_SCRIPT],
        env: { ELECTRON_RUN_AS_NODE: '1', [RELAY_ENV.url]: relayUrl, [RELAY_ENV.token]: token, [RELAY_ENV.mode]: mode },
      },
    },
  }
}

/** The default setting ("claude", "codex", or empty): Scop finds or installs the tool. A path the user typed is theirs to fix. */
function isBareCommand(setting: string): boolean {
  return !setting || !setting.includes('/')
}

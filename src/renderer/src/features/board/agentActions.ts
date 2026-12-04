import type { AgentEvent, AgentRunRequest, PermissionAnswer, ResumableTask } from '@shared/bridge'
import { create } from 'zustand'
import { approvalBrief, planApproval, skipReviewNote, skipsReview, type ApprovalPlan } from '@shared/approval'
import { blockersBrief, listKeys, openBlockers } from '@shared/blockers'
import { agentColumnFor, checkpointBrief, isCheckpoint } from '@shared/columns'
import { optionFor, permissionAnswer } from '@shared/permissions'
import { mergeQueued, type QueuedMessage } from '@shared/queue'
import { runProvider } from '@shared/sessions'
import { commandLabel, setupRecord, type WorktreeSetupResult } from '@shared/worktree-setup'
import type { Actor, Attachment, ID, MindMap, Project, Status, Task, ThreadEntry } from '@shared/types'
import { bridge } from '@/bridge'
import { toast } from '@/ds'
import { offerInstallAfterMerge } from '@/features/shipping'
import { newId, now } from '@/state/ids'
import { owned } from '@/state/owner'
import { linkBoardOf, taskKey, useScop } from '@/state/store'
import { startingStatus } from '@/state/defaults'
import { isAgentBusy, statusById, statusOfCategory } from './taskMeta'
import { formatDuration } from './time'
import { createFinisher } from './finish'

/**
 * Agent orchestration for a task: building the run request (brief, linked map
 * context, working directory) and talking to the bridge. The board, the task view
 * and the command palette all start, message and stop agents through here.
 */

export async function startAgent(taskId: ID, note?: string, by: Actor = 'user'): Promise<void> {
  const { task, project } = lookup(taskId)
  if (isAgentBusy(task)) return
  markQueued(task, by)
  await deliver(
    taskId,
    'Couldn’t start the agent',
    async () => {
      await ensureWorktree(taskId)
      const fresh = lookup(taskId).task
      return buildRequest(fresh, project, brief(fresh, note), fresh.attachments)
    },
    (request) => bridge.agent.start(request),
  )
}

/**
 * Requests on their way to a task's agent: a worktree being made and set up (minutes, with a setup command), or the
 * linked notes being read. No run exists for them yet, so Stop calls them off here; once sent, main's own launch
 * tracking takes over (src/main/agent/launches.ts).
 */
const pendingRequests = new Map<ID, Set<symbol>>()

function pend(taskId: ID): { wanted(): boolean } {
  const token = Symbol(taskId)
  const set = pendingRequests.get(taskId) ?? new Set()
  set.add(token)
  pendingRequests.set(taskId, set)
  return {
    /** Still to be sent, and no longer pending; false once Stop called it off. */
    wanted() {
      const live = pendingRequests.get(taskId)
      if (!live?.delete(token)) return false
      if (!live.size) pendingRequests.delete(taskId)
      return true
    },
  }
}

/** Builds a request and hands it to the agent, unless Stop called it off on the way. A failure says why, unless stopped. */
async function deliver(taskId: ID, failure: string, build: () => Promise<AgentRunRequest>, send: (request: AgentRunRequest) => Promise<unknown>): Promise<void> {
  const request = pend(taskId)
  let sent = false
  try {
    const built = await build()
    if (!request.wanted()) return
    sent = true
    await send(built)
  } catch (error) {
    if (sent || request.wanted()) fail(taskId, failure, error)
  }
}

/** Calls off every request still on its way to the task's agent. True when there was one. */
function callOffRequests(taskId: ID): boolean {
  return pendingRequests.delete(taskId)
}

/**
 * Posts the user's message to the thread and delivers it to the agent, starting it if it never ran. `by` says who
 * posted it: you, or the Delegate for you. While the agent is busy with a turn the message waits in the task's queue
 * (features/board/queue.ts) and goes once the turn ends; a run paused on a permission takes it as the answer.
 */
export const sendToAgent = owned('agent.send', sendToAgentAsOwner)
async function sendToAgentAsOwner(taskId: ID, text: string, attachments: Attachment[] = [], by: Actor = 'user'): Promise<void> {
  const { task } = lookup(taskId)
  const message = outgoing(text, attachments, by)
  if (isAgentBusy(task) && !task.agent.permission) {
    useScop.getState().updateTask(taskId, { queue: [...(task.queue ?? []), message] })
    return
  }
  return deliverMessages(taskId, [message])
}

/**
 * Hands queued messages to the agent as your next turn: each shows in the thread as you wrote it, and the agent reads
 * them together, in order. A card in Review gets a review turn, as a reply written there would.
 */
export function deliverQueued(taskId: ID, messages: QueuedMessage[]): Promise<void> {
  if (!messages.length) return Promise.resolve()
  const { task, project } = lookup(taskId)
  const inReview = statusById(project, task.statusId)?.category === 'review' && !isAgentBusy(task) && !task.agent.permission
  return deliverMessages(taskId, messages, inReview)
}

/** A message as it waits in a queue or goes out: the queue and a direct send share one shape. */
function outgoing(text: string, attachments: Attachment[], by: Actor): QueuedMessage {
  return { id: newId(), text, attachments: attachments.length ? attachments : undefined, createdAt: now(), ...via(by) }
}

async function deliverMessages(taskId: ID, messages: QueuedMessage[], inReview = false): Promise<void> {
  const { task, project } = lookup(taskId)
  const by: Actor = messages[0]?.via === 'delegate' ? 'delegate' : 'user'
  for (const m of messages) {
    append(taskId, { kind: 'message', id: newId(), createdAt: now(), author: 'user', ...(m.via && { via: m.via }), text: m.text, attachments: m.attachments, ...(inReview && { inReview: true }) })
  }
  const { text, attachments } = mergeQueued(messages)
  if (inReview) {
    useScop.getState().updateTask(taskId, { agent: { ...task.agent, state: 'queued', activity: 'Reading your message', phase: undefined, finishedAt: undefined } })
    await deliver(taskId, 'Couldn’t reach the agent', async () => ({ ...(await buildRequest(lookup(taskId).task, project, text, attachments)), inReview: true }), (request) => bridge.agent.send(request))
    return
  }
  // A pending permission is answered in place: the run is paused on it, not finished.
  if (task.agent.permission) {
    try {
      await bridge.agent.answerPermission(taskId, task.agent.permission.id, permissionAnswer(text, task.agent.permission))
    } catch (error) {
      fail(taskId, 'Couldn’t reach the agent', error)
    }
    return
  }
  if (!task.agent.sessionId && (task.agent.state === 'idle' || task.agent.state === 'error')) return startAgent(taskId, text, by)
  if (!isAgentBusy(task)) markQueued(task, by)
  await deliver(taskId, 'Couldn’t reach the agent', () => buildRequest(lookup(taskId).task, project, text, attachments), (request) => bridge.agent.send(request))
}

/**
 * A message written in the review: the agent answers it, or makes the change
 * asked for, and the card stays in Review while the diff and brief update in
 * place. While the agent is running or waiting on a permission, it's an
 * ordinary message to that run (queued while it runs).
 */
export async function talkInReview(taskId: ID, text: string, attachments: Attachment[] = []): Promise<void> {
  const { task } = lookup(taskId)
  if (isAgentBusy(task) || task.agent.permission) return sendToAgent(taskId, text, attachments)
  return deliverMessages(taskId, [outgoing(text, attachments, 'user')], true)
}

/** A reply to a task from anywhere: a card in Review gets a review turn and stays there; any other is handed back to its agent. */
export const replyToTask = owned('agent.reply', replyToTaskAsOwner)
function replyToTaskAsOwner(taskId: ID, text: string, attachments: Attachment[] = []): Promise<void> {
  const { task, project } = lookup(taskId)
  const inReview = statusById(project, task.statusId)?.category === 'review'
  return (inReview ? talkInReview : sendToAgent)(taskId, text, attachments)
}

/** What the resumed agent is told; the thread shows an event instead. */
const RESUME_PROMPT =
  'Tanomu was restarted (quit, updated or rebuilt) while you were working on this task, which interrupted you. Check where things stand, then carry on from where you left off.'

/** Picks up the tasks whose agent was cut off by Scop quitting, crashing or being updated. */
export async function resumeInterruptedAgents(): Promise<void> {
  const shownRunning = useScop.getState().tasks.filter(wasCutOff).map((task) => task.id)
  const tasks = await bridge.agent.interrupted(shownRunning).catch((): ResumableTask[] => [])
  await Promise.all(tasks.map((run) => resumeAfterRestart(run.taskId, run)))
}

/**
 * Saved as running, or failed with Claude Code's own interrupted-mid-turn result: what a killed CLI reports, as when
 * builds before this one quit.
 */
function wasCutOff(task: Task): boolean {
  if (task.agent.state === 'running' || task.agent.state === 'queued') return true
  if (task.agent.state !== 'error' || !task.agent.sessionId) return false
  const lastProblem = task.thread.findLast((entry) => entry.kind === 'event' && entry.tone === 'danger')
  return lastProblem?.kind === 'event' && lastProblem.text.startsWith('[ede_diagnostic]')
}

async function resumeAfterRestart(taskId: ID, run: ResumableTask): Promise<void> {
  if (!useScop.getState().tasks.some((t) => t.id === taskId)) return
  const { task } = lookup(taskId)
  const sessionId = run.sessionId ?? task.agent.sessionId
  const provider = run.sessionId ? run.provider : task.agent.provider
  useScop.getState().updateTask(taskId, { agent: { ...task.agent, sessionId, provider, permission: undefined } })
  if (!sessionId) {
    note(taskId, 'Tanomu restarted before the agent got going. Started it again.')
    useScop.getState().updateTask(taskId, { agent: { ...lookup(taskId).task.agent, state: 'idle' } })
    return startAgent(taskId)
  }
  note(taskId, 'Tanomu restarted while the agent was working. Picked up where it left off.')
  return continueSession(taskId, RESUME_PROMPT)
}

/** A stopped or failed run whose session can carry on, instead of starting the task over. */
export function isResumable(task: Task): boolean {
  const provider = runProvider(task, useScop.getState().settings.provider ?? 'claude', true)
  const sameProvider = (task.agent.provider ?? 'claude') === provider
  return !!task.agent.sessionId && sameProvider && (task.agent.state === 'stopped' || task.agent.state === 'error')
}

/** Continues the task's agent session where it stopped. */
export async function resumeAgent(taskId: ID): Promise<void> {
  if (isAgentBusy(lookup(taskId).task)) return
  note(taskId, 'Resumed the agent where it left off.')
  return continueSession(taskId, 'You were stopped partway through this task. Check where things stand, then carry on from where you left off.')
}

/** ⌘↵ and the sidebar button: resume a stopped session, otherwise start. */
export function startOrResume(taskId: ID): Promise<void> {
  return isResumable(lookup(taskId).task) ? resumeAgent(taskId) : startAgent(taskId)
}

async function continueSession(taskId: ID, prompt: string): Promise<void> {
  const { project } = lookup(taskId)
  markQueued(lookup(taskId).task)
  await deliver(taskId, 'Couldn’t resume the agent', () => buildRequest(lookup(taskId).task, project, prompt), (request) => bridge.agent.send(request))
}

const note = (taskId: ID, text: string) => append(taskId, { kind: 'event', id: newId(), createdAt: now(), text, tone: 'neutral' })

/**
 * Answers the permission the task's agent is waiting on, from anywhere (the inbox, the
 * Delegate): the thread shows the option picked, as if typed there. False when nothing waits.
 */
export const answerPermission = owned('agent.answerPermission', answerPermissionAsOwner)
async function answerPermissionAsOwner(taskId: ID, decision: PermissionAnswer['decision'], message?: string, by: Actor = 'user'): Promise<boolean> {
  const { task } = lookup(taskId)
  const request = task.agent.permission
  if (!request) return false
  const label = optionFor(request, decision)?.label ?? (decision === 'deny' ? 'Deny' : 'Allow')
  append(taskId, { kind: 'message', id: newId(), createdAt: now(), author: 'user', ...via(by), text: decision === 'deny' && message?.trim() ? `${label}: ${message.trim()}` : label })
  // A risky request offers no rule: "always" there is a single yes.
  const offered = optionFor(request, decision) ? decision : decision === 'always' ? 'allow' : decision
  const answer: PermissionAnswer = offered === 'deny' ? { decision: 'deny', message } : { decision: offered }
  try {
    await bridge.agent.answerPermission(taskId, request.id, answer)
  } catch (error) {
    fail(taskId, 'Couldn’t reach the agent', error)
  }
  return true
}

/**
 * You moved a task into a column by hand. A checkpoint puts its agent to work
 * on the column's instructions at once; any other column is just a move.
 */
export function moveToColumn(taskId: ID, statusId: ID, move: (taskId: ID, statusId: ID) => void = useScop.getState().setTaskStatus): void {
  const { task, project } = lookup(taskId)
  const status = statusById(project, statusId)
  const wasThere = task.statusId === statusId
  move(taskId, statusId)
  if (!status || wasThere || !isCheckpoint(status) || isAgentBusy(task)) return
  void runColumn(taskId, status)
}

function runColumn(taskId: ID, status: Status): Promise<void> {
  return briefAgent(taskId, checkpointBrief(status))
}

/** Gives the task's agent a turn with `prompt`, continuing its session (or starting it), without posting it as your message. */
export async function briefAgent(taskId: ID, prompt: string): Promise<void> {
  if (!lookup(taskId).task.agent.sessionId) return startAgent(taskId, prompt)
  markQueued(lookup(taskId).task)
  await deliver(taskId, 'Couldn’t reach the agent', () => {
    const { task, project } = lookup(taskId)
    return buildRequest(task, project, prompt)
  }, (request) => bridge.agent.send(request))
}

/** Tasks whose approval step (marking the PR ready, merging…) is running. */
export const useApproving = create<{ ids: ID[] }>(() => ({ ids: [] }))
const setApproving = (taskId: ID, on: boolean) =>
  useApproving.setState((s) => ({ ids: on ? [...s.ids, taskId] : s.ids.filter((id) => id !== taskId) }))

/** What approving this task will do, from its project's "Also when you approve" setting. */
export function approvalPlanFor(taskId: ID): ApprovalPlan {
  const { task, project } = lookup(taskId)
  return planApproval(task, project)
}

/**
 * Review › Approve: runs the project's approval step (marks the PR ready, merges…),
 * then moves the card to Done. If the step fails the card stays in Review and the
 * thread says why. Resolves with what happened, for the Delegate to report.
 */
export const approveTask = owned('agent.approve', approveTaskAsOwner)
async function approveTaskAsOwner(taskId: ID, by: Actor = 'user'): Promise<{ ok: boolean; text: string }> {
  if (useApproving.getState().ids.includes(taskId)) return { ok: false, text: 'Already approving it.' }
  const outcome = await runApproval(taskId, by)
  if (outcome.ok) {
    // Accepting a result that had nothing to act on needs no line: the status move says it.
    if (outcome.acted) append(taskId, { kind: 'event', id: newId(), createdAt: now(), text: outcome.did ? `Approved. ${outcome.did}.` : 'Approved.', tone: 'success' })
    return { ok: true, text: outcome.did ?? `moved to ${outcome.doneName}` }
  }
  append(taskId, { kind: 'event', id: newId(), createdAt: now(), text: `${outcome.title}: ${outcome.reason} The card stays in Review.`, tone: 'danger' })
  toast({ title: outcome.title, body: outcome.reason })
  return { ok: false, text: `${outcome.title}: ${outcome.reason}` }
}

type ApprovalOutcome =
  | { ok: true; doneName: string; /** A step ran (the project's approval does something for this task). */ acted: boolean; /** What it did, "Merged `b` into `main`"; none when there was nothing to do. */ did?: string }
  | { ok: false; title: string; reason: string; /** The step, as in "couldn't merge into main". */ step: string }

/** The project's approval step, then Done: shared by Approve and by finishing without review, which differ only in what a failure does. */
async function runApproval(taskId: ID, by: Actor | 'agent'): Promise<ApprovalOutcome> {
  const { task, project } = lookup(taskId)
  const plan = planApproval(task, project)
  const done = statusOfCategory(project, 'done')
  const doneName = done?.name ?? 'Done'
  const toDone = () => {
    const latest = lookup(taskId).task
    if (done && latest.statusId !== done.id) useScop.getState().setTaskStatus(taskId, done.id, by)
  }
  const step = plan.step
  if (step.kind === 'none') {
    toDone()
    return { ok: true, doneName, acted: false }
  }
  if (step.kind === 'agent') {
    toDone()
    void briefAgent(taskId, approvalBrief(step.instructions, done?.name))
    return { ok: true, doneName, acted: true, did: 'Handed the agent this project’s approval instructions' }
  }
  setApproving(taskId, true)
  try {
    let did: string | undefined
    if (step.kind === 'pr-ready') {
      await bridge.pr.markReady(step.cwd, step.url)
      did = `Marked pull request [#${step.number}](${step.url}) ready for review`
    } else if (step.kind === 'pr-merge') {
      await bridge.pr.merge(step.cwd, step.url)
      did = `Merged pull request [#${step.number}](${step.url})`
    } else {
      const merged = await bridge.git.mergeBranch(step.repo, step.branch, step.base, step.worktree)
      did = merged ? `Merged \`${step.branch}\` into \`${step.base}\`` : undefined
      // Merged into the checkout this Scop was built from (Scop working on itself): offer to install the result.
      if (merged) void offerInstallAfterMerge(step.repo, step.base)
    }
    toDone()
    return { ok: true, doneName, acted: true, did }
  } catch (error) {
    const stepName = `${plan.label.charAt(0).toLowerCase()}${plan.label.slice(1)}`
    return { ok: false, title: `Couldn’t ${stepName}`, reason: message(error), step: stepName }
  } finally {
    setApproving(taskId, false)
  }
}

/* ───────── Finishing without review ───────── */

const finisher = createFinisher({
  lookup: (taskId) => {
    const { tasks, projects } = useScop.getState()
    const task = tasks.find((t) => t.id === taskId)
    const project = task && projects.find((p) => p.id === task.projectId)
    return task && project ? { task, project } : undefined
  },
  apply: (event) => useScop.getState().applyAgentEvent(event),
  approve: async (taskId) => {
    const outcome = await runApproval(taskId, 'agent')
    return outcome.ok ? { ok: true, did: outcome.did } : outcome
  },
  approving: (taskId) => useApproving.getState().ids.includes(taskId),
  note: (taskId, text, tone) => append(taskId, { kind: 'event', id: newId(), createdAt: now(), text, tone }),
  handBack: (taskId, prompt) => void briefAgent(taskId, prompt),
  toReview: (taskId, title, reason) => {
    const review = statusOfCategory(lookup(taskId).project, 'review')
    if (review) useScop.getState().setTaskStatus(taskId, review.id, 'agent')
    append(taskId, { kind: 'event', id: newId(), createdAt: now(), text: `${title}: ${reason}`, tone: 'danger' })
    toast({ title, body: reason })
  },
})

/**
 * Every agent event passes through here on its way to the store: a project that skips review
 * finishes its tasks instead of stopping them in Review (see finish.ts).
 */
export const routeAgentEvent = (event: AgentEvent): void => void finisher.route(event)

/**
 * Stops the task's agent wherever it is: requests still on their way are called off here, and main stops the live
 * run or the launch under way, or, with nothing alive, reports the task stopped. Offered whenever `canStop` says so.
 */
export const stopAgent = owned('agent.stop', stopAgentAsOwner)
async function stopAgentAsOwner(taskId: ID): Promise<void> {
  // A request still being built never reaches main. A setup command already running finishes.
  if (callOffRequests(taskId)) {
    const { task } = lookup(taskId)
    useScop.getState().updateTask(taskId, { agent: { ...task.agent, state: 'stopped', activity: undefined, finishedAt: now() } })
  }
  try {
    await bridge.agent.stop(taskId)
  } catch (error) {
    toast({ title: 'Couldn’t stop the agent', body: message(error) })
  }
}

/* ───────── Worktrees ───────── */

/** Creates the task's worktree now. Used by the sidebar; agent starts call it implicitly for code tasks. */
export async function createWorktree(taskId: ID): Promise<void> {
  const { task, project } = lookup(taskId)
  const repo = repoOf(task, project)
  if (!repo || task.workspace.worktree) return
  let worktree: NonNullable<Task['workspace']['worktree']>
  try {
    worktree = await bridge.git.worktreeAdd(repo, branchName(project, task))
    const latest = lookup(taskId).task
    useScop.getState().updateTask(taskId, { workspace: { ...latest.workspace, worktree } })
    append(taskId, { kind: 'event', id: newId(), createdAt: now(), text: `Created worktree on \`${worktree.branch}\``, tone: 'neutral' })
  } catch (error) {
    toast({ title: 'Couldn’t create the worktree', body: message(error) })
    throw error
  }
  await setUpWorktree(taskId, repo, worktree)
}

/**
 * Runs the project's setup command (Settings → General) in a new worktree. A failure is reported
 * but not fatal: the agent still starts, and its prompt says the folder may not be ready.
 */
async function setUpWorktree(taskId: ID, repo: string, worktree: NonNullable<Task['workspace']['worktree']>): Promise<void> {
  const { task, project } = lookup(taskId)
  const command = project.worktreeSetup?.trim()
  if (!command) return
  const store = useScop.getState()
  if (task.agent.state === 'queued') store.updateTask(taskId, { agent: { ...task.agent, activity: 'Setting up the worktree' } })
  const result = await bridge.git
    .worktreeSetup({ command, repo, worktree, taskKey: taskKey(project, task) })
    .catch((error): WorktreeSetupResult => ({ ok: false, output: message(error), durationMs: 0 }))

  const latest = lookup(taskId).task
  if (latest.workspace.worktree?.path !== worktree.path) return
  const setup = setupRecord(command, result)
  store.updateTask(taskId, { workspace: { ...latest.workspace, worktree: { ...latest.workspace.worktree, setup } } })
  if (latest.agent.state === 'queued') store.updateTask(taskId, { agent: { ...latest.agent, activity: 'Starting' } })
  const code = (text: string, max?: number) => `\`${commandLabel(text.replaceAll('`', "'"), max)}\``
  if (setup.ok) {
    const took = result.durationMs >= 1000 ? ` in ${formatDuration(result.durationMs)}` : ''
    append(taskId, { kind: 'event', id: newId(), createdAt: now(), text: `Set up the worktree with ${code(command)}${took}`, tone: 'neutral' })
    return
  }
  // The agent hears the whole tail through its prompt; the thread and the toast show the line that says why.
  const lastLine = setup.output?.split('\n').pop()
  const why = lastLine ? `: ${code(lastLine, 100)}` : ''
  append(taskId, { kind: 'event', id: newId(), createdAt: now(), text: `Worktree setup ${code(command)} failed (${setup.reason})${why}`, tone: 'warning' })
  toast({ title: 'Worktree setup failed', body: lastLine ?? setup.reason })
}

export async function removeWorktree(taskId: ID): Promise<void> {
  const { task, project } = lookup(taskId)
  const worktree = task.workspace.worktree
  const repo = repoOf(task, project)
  if (!worktree || !repo) return
  try {
    await bridge.git.worktreeRemove(repo, worktree.path)
    useScop.getState().updateTask(taskId, { workspace: { ...lookup(taskId).task.workspace, worktree: undefined } })
  } catch (error) {
    toast({ title: 'Couldn’t remove the worktree', body: message(error) })
  }
}

/** Every task gets its own worktree when its folder is a git repo, so agents never collide. */
async function ensureWorktree(taskId: ID) {
  const { task, project } = lookup(taskId)
  const repo = repoOf(task, project)
  if (task.workspace.worktree || !repo || !(await bridge.git.isRepo(repo).catch(() => false))) return
  // A failed worktree is not fatal: the agent still runs, in the repository itself.
  await createWorktree(taskId).catch(() => undefined)
}

/* ───────── Request ───────── */

async function buildRequest(task: Task, project: Project, prompt: string, attachments?: Attachment[]): Promise<AgentRunRequest> {
  return {
    task,
    prompt,
    context: await loadContext(task, project),
    cwd: task.workspace.worktree?.path ?? repoOf(task, project),
    repo: repoOf(task, project),
    attachments: attachments?.length ? attachments : undefined,
    columns: project.statuses,
    skipReview: skipsReview(project) ? skipReviewNote(planApproval(task, project), statusOfCategory(project, 'done')?.name) : undefined,
  }
}

/** A codebase's skills map holds its skill files only, not every Markdown file in the repo. */
const diskNotes = (map: MindMap) => (map.kind === 'skills' ? bridge.maps.scanSkills(map.rootPath!) : bridge.maps.list(map.rootPath!))

/** Files of every linked map: from disk for maps with a root, from the workspace otherwise. */
async function loadContext(task: Task, project: Project): Promise<AgentRunRequest['context']> {
  const { mapFiles } = useScop.getState()
  const maps = project.maps.filter((map) => task.mapIds.includes(map.id))
  return Promise.all(
    maps.map(async (map) => ({
      map: map.name,
      mapId: map.id,
      root: map.rootPath,
      files: map.rootPath ? await diskNotes(map).catch(() => []) : (mapFiles[map.id] ?? []),
    })),
  )
}

function brief(task: Task, note?: string): string {
  const parts = [`# ${task.title.trim() || 'Untitled task'}`]
  if (task.description.trim()) parts.push(task.description.trim())
  const buildsOn = blockersBrief(task, linkBoardOf(useScop.getState()))
  if (buildsOn) parts.push(buildsOn)
  if (task.attachments.length) parts.push(`Attachments: ${task.attachments.map((a) => a.name).join(', ')}`)
  if (note?.trim()) parts.push(note.trim())
  return parts.join('\n\n')
}

/* ───────── Helpers ───────── */

function lookup(taskId: ID): { task: Task; project: Project } {
  const { tasks, projects } = useScop.getState()
  const task = tasks.find((t) => t.id === taskId)
  const project = task && projects.find((p) => p.id === task.projectId)
  if (!task || !project) throw new Error(`Task ${taskId} not found`)
  return { task, project }
}

const repoOf = (task: Task, project: Project) => task.workspace.cwd ?? project.repoPath

/** Marks a message the Delegate posted on the user's word. */
const via = (by: Actor) => (by === 'delegate' ? { via: 'delegate' as const } : {})

const append = (taskId: ID, entry: ThreadEntry) => useScop.getState().appendEntry(taskId, entry)

/** The ball is with the agent now: queued until it picks the task up, and in Working. */
function markQueued(task: Task, by: Actor = 'user') {
  endHold(task)
  const store = useScop.getState()
  store.updateTask(task.id, {
    agent: { ...task.agent, state: 'queued', activity: 'Starting', phase: undefined, finishedAt: undefined },
  })
  const project = store.projects.find((p) => p.id === task.projectId)
  const working = project && agentColumnFor(project.statuses, task)
  if (working) store.setTaskStatus(task.id, working.id, by)
}

/**
 * A task held for its blockers (see shared/blockers.ts) stops being held once its agent
 * runs, whoever started it. Starting it before they are merged is the user's call; the
 * thread says so.
 */
function endHold(task: Task) {
  const open = openBlockers(task, linkBoardOf(useScop.getState()))
  if (task.startWhenUnblocked) useScop.getState().updateTask(task.id, { startWhenUnblocked: undefined })
  if (open.length && (task.startWhenUnblocked || task.agent.state === 'idle')) {
    note(task.id, `Started before ${listKeys(open.map((b) => b.key))} ${open.length === 1 ? 'was' : 'were'} merged.`)
  }
}

/** The run never got going: say why, and hand the card back to the Inbox like a failed run. */
function fail(taskId: ID, title: string, error: unknown) {
  const { task, project } = lookup(taskId)
  const store = useScop.getState()
  store.updateTask(taskId, { agent: { ...task.agent, state: 'error', activity: undefined, finishedAt: now() } })
  if (statusById(project, task.statusId)?.category === 'active') store.setTaskStatus(taskId, startingStatus(project).id, 'agent')
  append(taskId, { kind: 'event', id: newId(), createdAt: now(), text: `${title}: ${message(error)}`, tone: 'danger' })
  toast({ title, body: message(error) })
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

function branchName(project: Project, task: Task): string {
  const slug = task.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40)
  return `scop/${taskKey(project, task).toLowerCase()}${slug ? `-${slug}` : ''}`
}

import { createElement, useEffect } from 'react'
import { create } from 'zustand'
import { useShallow } from 'zustand/react/shallow'
import type { DelegateEvent, DelegateProject, DelegateRequest, DelegateToolResult } from '@shared/bridge'
import type { SetupEvent } from '@shared/setup'
import { PEER_LIMITS, clipReply, peerRefusal, peerToolRefusal, replyForSender, type Asker, type TurnOrigin } from '@shared/delegate-peers'
import { replyForTask, type TaskMessage } from '@shared/delegate-tasks'
import { needsDelegate, plainUpdates, type TaskUpdate } from '@shared/delegate-updates'
import type { LinkPreview } from '@shared/links'
import { mergeQueued, type QueuedMessage } from '@shared/queue'
import { BOARD_ENABLED } from '@shared/product'
import type { Attachment, DelegateExchange, DelegateMessage, ID, Project } from '@shared/types'
import { bridge } from '@/bridge'
import { Button, dismissToast, toast } from '@/ds'
import { newId, now } from '@/state/ids'
import { isPanel, owned } from '@/state/owner'
import { conversationOf, taskKey, useScop, type ScopState } from '@/state/store'
import { isParked, parkedEnd, showDelegate, useStrip } from '@/state/strip'
import { setupContext } from '@/features/guide/steps'
import { addToQueue, delegateQueueKey, queuedMessage, takeAllFromQueue, takeFromQueue, useQueueHolds } from '@/features/board/queue'
import { waitingItems } from './inbox-items'
import { newQuestions } from './questions'
import { bindTurn, delegateMessage, replyId, replyText, updateReply } from './reply'
import { runDelegateTool } from './tools'
import { addStep, worthTelling } from './work'
import { findProject, type ToolContext } from './tools/lookup'
import { currentMilestones, detectUpdates, followedTasks, mergeUpdates, stillStanding, updatesByProject, type Milestones } from './updates'

/**
 * Each project has its own Delegate: its own conversation (in the store, by project id), its
 * own Claude session in main, its own inbox and its own news. The one you talk to is the
 * project you're in; switching project switches the conversation. Without the board
 * (shared/product) it has no inbox or news: nothing watches tasks, and it looks after the
 * project's maps and skills.
 */

/** How much of the conversation travels with each turn (used when the Delegate's session starts over). */
const HISTORY_MESSAGES = 20

/** A turn in flight. Not persisted: a reload simply ends it. */
interface DelegateTurn {
  turnId?: ID
  /** Live one-liner while the Delegate works. */
  activity?: string
}

const IDLE: DelegateTurn = {}

/** Each project's turn in flight, by project id: projects' Delegates work side by side. The menu bar panel mirrors it (mirror.ts). */
export const useDelegateTurns = create<Record<ID, DelegateTurn>>(() => ({}))
const useTurns = useDelegateTurns

/** The turn in flight in a project's conversation. */
export const useDelegateTurn = (projectId: ID) => useTurns((s) => s[projectId] ?? IDLE)
const turnIn = (projectId: ID) => useTurns.getState()[projectId] ?? IDLE
const setTurn = (projectId: ID, turn: DelegateTurn) => useTurns.setState({ [projectId]: turn })

/** Updates each project's Delegate posted on its own since you last saw that conversation, by project id. */
const useUnread = create<Record<ID, number>>(() => ({}))

/** Updates the project's Delegate posted while you weren't looking at it: a mark on the launcher. */
export const useDelegateUnread = (projectId: ID) => useUnread((s) => s[projectId] ?? 0)

/**
 * Projects whose Delegate has news you haven't seen, leaving out `except` (the one you're in):
 * the mark on the top bar's project switcher and in its menu.
 */
export const useDelegateNews = (except?: ID) => useUnread(useShallow((s) => Object.keys(s).filter((id) => id !== except && s[id] > 0)))

/** The first project, in your order, whose Delegate has news you haven't seen: where "Go to Delegate news" (G N) goes. */
export function nextDelegateNews(): ID | undefined {
  const { projects, activeProjectId, delegateOpen } = useScop.getState()
  const unread = useUnread.getState()
  return projects.find((p) => unread[p.id] > 0 && !(delegateOpen && p.id === activeProjectId))?.id
}

/* ───────── Conversation ───────── */

/**
 * Sends a message to a project's Delegate (the one you're in by default). The user's
 * message id doubles as the turn id. Linked Linear issues and Slack threads travel as
 * files (so they can go on the tasks it files) and as text for its prompt.
 */
export const sendToDelegate = owned('delegate.send', sendToDelegateAsOwner)
async function sendToDelegateAsOwner(text: string, files: Attachment[] = [], links: LinkPreview[] = [], projectId = useScop.getState().activeProjectId, withoutView = false): Promise<void> {
  const message = queuedMessage(text, files, queueExtras(links, withoutView))
  // Mid-turn, your message waits in the Delegate's queue and goes when the turn ends.
  if (turnIn(projectId).turnId) return addToQueue(delegateQueueKey(projectId), message)
  stopped.delete(projectId)
  return startTurn(projectId, [message])
}

/**
 * Starts a turn with your messages: each shows in the conversation as written, and the Delegate
 * reads them together, in order. The last message's id doubles as the turn id.
 */
async function startTurn(projectId: ID, messages: QueuedMessage[]): Promise<void> {
  const state = useScop.getState()
  const turnId = newId()
  const history = conversationHistory(state, projectId)
  // This project's updates not told yet ride along with your message, and the Delegate mentions them in its answer.
  const updates = takeUpdatesForTurn(projectId)
  bindTurn(turnId, projectId)
  messages.forEach((m, index) => {
    const shown = [...(m.attachments ?? []), ...(m.links ?? []).flatMap((link) => link.attachments)]
    state.appendDelegateMessage(projectId, { id: index === messages.length - 1 ? turnId : newId(), author: 'user', text: m.text, attachments: shown.length ? shown : undefined, createdAt: now() })
  })
  const { text, attachments: files, links } = mergeQueued(messages)
  const attachments = [...files, ...links.flatMap((link) => link.attachments)]
  setTurn(projectId, { turnId, activity: 'Thinking' })
  turnWork.set(turnId, { started: Date.now(), steps: [], reads: 0, searches: 0 })
  try {
    await bridge.delegate.send({
      ...turnBasics(state, projectId, turnId, history, messages.at(-1)?.withoutView),
      text,
      attachments: attachments.length ? attachments : undefined,
      links: links.length ? links.map(({ service, url, title, text, attachments }) => ({ service, url, title, text, files: attachments.map((a) => a.name) })) : undefined,
      updates: updates.length ? updates : undefined,
    })
  } catch (error) {
    handleEvent({ type: 'done', turnId, projectId, error: error instanceof Error ? error.message : String(error) })
  }
}

/* ───────── Queue ───────── */

/** Projects whose Delegate you stopped: its queue waits until you send it something, or send a queued message now. */
const stopped = new Set<ID>()

/** Whether you stopped this project's Delegate, so its queue waits for your word. */
export const isDelegateStopped = (projectId: ID): boolean => stopped.has(projectId)
/** Projects whose Delegate is being interrupted by Send now: the queue stays put while the old turn winds down. */
const interrupting = new Set<ID>()

/** Sends one of the Delegate's queued messages now (the first when no id is given), interrupting its turn. */
export const sendDelegateQueuedNow = owned('delegate.sendQueuedNow', async (projectId: ID, id?: ID): Promise<void> => {
  const taken = takeFromQueue(delegateQueueKey(projectId), id)
  if (taken) await interruptWith(projectId, taken)
})

/** Sends what's in the message box straight away, interrupting the Delegate instead of queueing it. */
export const sendNowToDelegate = owned('delegate.sendNow', (text: string, files: Attachment[], links: LinkPreview[], projectId: ID, withoutView?: boolean): Promise<void> =>
  interruptWith(projectId, queuedMessage(text, files, queueExtras(links, !!withoutView))),
)

/** What a message to the Delegate carries besides its text and files. */
function queueExtras(links: LinkPreview[], withoutView: boolean): Partial<QueuedMessage> {
  return { ...(links.length ? { links } : {}), ...(withoutView ? { withoutView: true } : {}) }
}

async function interruptWith(projectId: ID, message: QueuedMessage): Promise<void> {
  stopped.delete(projectId)
  interrupting.add(projectId)
  try {
    if (turnIn(projectId).turnId) await bridge.delegate.stop(projectId).catch(() => undefined)
    await startTurn(projectId, [message])
  } finally {
    interrupting.delete(projectId)
  }
}

/** Hands each idle Delegate its queue as one turn. */
function deliverDelegateQueues() {
  for (const { id } of useScop.getState().projects.filter((p) => p.delegateQueue?.length)) {
    // Read afresh: starting one turn changes the store, which may already have sent the next queue.
    const queue = useScop.getState().projects.find((p) => p.id === id)?.delegateQueue
    const key = delegateQueueKey(id)
    const editing = useQueueHolds.getState()[key]
    if (!queue?.length || turnIn(id).turnId || stopped.has(id) || interrupting.has(id) || queue.some((m) => m.id === editing)) continue
    const messages = takeAllFromQueue(key)
    void startTurn(id, messages)
  }
}

/**
 * Wakes the Delegate of the project you're in for something that happened during setup (a folder
 * was opened), with no message from the user: it picks the setup up from there. Does nothing
 * mid-turn, once setup is over, or without the board (setup leads to a first task).
 */
export async function wakeDelegateForSetup(event: SetupEvent): Promise<void> {
  const state = useScop.getState()
  const projectId = state.activeProjectId
  const setup = setupOf(state)
  if (!setup || turnIn(projectId).turnId) return
  const turnId = newId()
  bindTurn(turnId, projectId)
  setTurn(projectId, { turnId, activity: 'Thinking' })
  try {
    await bridge.delegate.send({ ...turnBasics(state, projectId, turnId, conversationHistory(state, projectId)), text: '', setup: { ...setup, event } })
  } catch (error) {
    handleEvent({ type: 'done', turnId, projectId, error: error instanceof Error ? error.message : String(error) })
  }
}

/** Setup hands off a first task, so it is only there with the board (shared/product). */
const setupOf = (state: ScopState) => (BOARD_ENABLED ? setupContext(state) : undefined)

/**
 * What every turn carries: the boards, whose Delegate it is, where the user is, what waits on them there, and how far
 * setup is. Without the board nothing waits and there is no setup, so a turn is the maps, the view and the message.
 */
function turnBasics(state: ScopState, projectId: ID, turnId: ID, history: DelegateRequest['history'], withoutView = false) {
  const waiting = waitingItems(state.tasks, state.projects.filter((p) => p.id === projectId))
  return {
    turnId,
    projects: state.projects.map(projectSummary),
    projectId,
    history,
    // You took the open note out of the message (the chip in the message box), so "this" means nothing in particular.
    viewing: withoutView ? 'nothing in particular: the user left what they have open out of this message' : viewing(state),
    waiting: {
      permissions: waiting.filter((i) => i.kind === 'permission').length,
      questions: waiting.filter((i) => i.kind === 'question').length,
      reviews: waiting.filter((i) => i.kind === 'review').length,
    },
    setup: setupOf(state),
  }
}

function conversationHistory(state: ScopState, projectId: ID) {
  const nameOf = (id: ID) => state.projects.find((p) => p.id === id)?.name ?? 'Another project'
  const keyOf = (id: ID) => {
    const task = state.tasks.find((t) => t.id === id)
    const project = task && state.projects.find((p) => p.id === task.projectId)
    return task && project ? taskKey(project, task) : 'A task'
  }
  return conversationOf(state, projectId)
    .map(({ author, text, ask, from, fromTask }) => ({
      author,
      text: [text, ask?.question].filter((t) => t?.trim()).join('\n\n'),
      ...(from && { from: nameOf(from) }),
      ...(fromTask && { task: keyOf(fromTask) }),
    }))
    .filter((m) => m.text)
    .slice(-HISTORY_MESSAGES)
}

/** Stops the Delegate's turn. Its queue stays, held, until you send it something. */
export const stopDelegate = owned('delegate.stop', (projectId: ID) => {
  stopped.add(projectId)
  void bridge.delegate.stop(projectId)
})

/** Puts the project's conversation into history and starts its Delegate on a fresh session. */
export const resetDelegate = owned('delegate.reset', resetDelegateAsOwner)
async function resetDelegateAsOwner(projectId: ID): Promise<void> {
  await bridge.delegate.reset(projectId)
  setTurn(projectId, IDLE)
  useScop.getState().archiveDelegate(projectId)
}

/**
 * Picks one of the project's earlier conversations back up. Its Delegate starts a fresh
 * session, which the recent messages travel with on the next turn.
 */
export const resumeConversation = owned('delegate.resume', resumeConversationAsOwner)
async function resumeConversationAsOwner(projectId: ID, conversationId: ID): Promise<void> {
  await bridge.delegate.reset(projectId)
  setTurn(projectId, IDLE)
  useScop.getState().resumeDelegate(projectId, conversationId)
}

/** Opens a project's Delegate, switching to the project first when it's another one. */
export function revealDelegate(projectId?: ID): void {
  const state = useScop.getState()
  if (projectId && projectId !== state.activeProjectId && state.projects.some((p) => p.id === projectId)) state.setProject(projectId)
  showDelegate()
}

function handleEvent(event: DelegateEvent) {
  if (event.type === 'reveal') return revealDelegate(event.projectId)
  if (event.type === 'task-message') return void answerTask(event)
  // Main names the turn's project, so its reply finds its conversation even in a window opened mid-turn.
  const { projectId } = event
  bindTurn(event.turnId, projectId)
  const isCurrent = turnIn(projectId).turnId === event.turnId
  const update = updateTurns.get(event.turnId)
  if (update?.cancelled) {
    if (event.type === 'done') updateTurns.delete(event.turnId)
    return
  }
  switch (event.type) {
    case 'text':
      if (update) startUpdateReply(event.turnId, update.updates)
      return updateReply(event.turnId, (m) => ({ ...m, text: m.text ? `${m.text}\n\n${event.text}` : event.text }))
    case 'activity': {
      const work = turnWork.get(event.turnId)
      if (work) work.steps = addStep(work.steps, event.activity)
      if (isCurrent) setTurn(projectId, { ...turnIn(projectId), activity: event.activity })
      return
    }
    case 'tool-call':
      return void runTool(event)
    case 'done': {
      if (update) return finishUpdate(event.turnId, update, event.error)
      // A failure Scop can fix (Claude Code isn't signed in) carries its button under the reply.
      if (event.error) updateReply(event.turnId, (m) => ({ ...m, text: [m.text, `I couldn’t finish that: ${event.error}`].filter(Boolean).join('\n\n'), ...(event.fix && { fix: event.fix }) }))
      if (isCurrent) setTurn(projectId, IDLE)
      sentByTurn.delete(event.turnId)
      keepWork(event.turnId)
      // An answer to another Delegate goes back to it; the asking conversation shows it, so it isn't news here.
      const peer = peerTurns.get(event.turnId)
      if (peer) {
        peerTurns.delete(event.turnId)
        peer.finish(event.error)
        // A task's agent asked: what the Delegate filed for it is news here, since you didn't ask for it.
        if (peer.asker === 'task' && !event.error && delegateMessage(replyId(event.turnId))?.taskRefs?.length) announce(projectId, replyText(event.turnId))
        return scheduleUpdates(projectId)
      }
      // You left the project mid-turn, or the Delegate took you elsewhere (opening another project's task): its answer is news there.
      // So is any answer that lands while you're in another app: a notification says it's back. Or while the Delegate
      // waits at the maps' edge: its peek there gets a dot.
      const away = projectId !== useScop.getState().activeProjectId || !document.hasFocus() || isParked('delegate')
      if (away && replyText(event.turnId)) announce(projectId, replyText(event.turnId))
      scheduleUpdates(projectId)
    }
  }
}

/* ───────── Updates ───────── */

/**
 * A project's Delegate speaks up on its own when tasks of that project it follows finish, ask
 * something, wait for an OK or fail. Updates gather per project for a short while so several
 * land in one message, then Scop wakes that project's Delegate with them. Nothing is sent while
 * you're mid-conversation with it; they ride along with your next message or follow its answer.
 */

/** Quiet time after the last update before the Delegate is woken, so a burst becomes one message. */
const SETTLE_MS = 12_000
/** Longest an update waits for things to settle. */
const MAX_WAIT_MS = 45_000
/** How much of the Delegate's update shows in a toast or notification. */
const PREVIEW_CHARS = 180

interface Waiting {
  updates: TaskUpdate[]
  since: number
  timer?: number
}

interface UpdateTurn {
  projectId: ID
  updates: TaskUpdate[]
  cancelled?: boolean
}

let milestones: Milestones = new Map()
/** Updates not told yet, by project. */
const waiting = new Map<ID, Waiting>()
/** Turns Scop started to tell updates, by turn id. */
const updateTurns = new Map<ID, UpdateTurn>()

function watchTasks(state: ScopState, quietly: boolean) {
  if (quietly) {
    milestones = currentMilestones(state.tasks, state.projects)
    return
  }
  const conversations = [state.delegate, ...(state.delegateHistory ?? []).map((c) => c.messages)]
  const found = detectUpdates(milestones, state.tasks, state.projects, followedTasks(state.settings.delegateUpdates ?? 'mine', conversations))
  milestones = found.milestones
  // A task's news goes to its own project's Delegate, whichever conversation filed it.
  for (const [projectId, updates] of updatesByProject(found.updates, state.tasks)) {
    const queue = waiting.get(projectId)
    waiting.set(projectId, { ...queue, updates: mergeUpdates(queue?.updates ?? [], updates), since: queue?.since ?? Date.now() })
    scheduleUpdates(projectId)
  }
}

/** Tasks a Delegate is about to tell you about, so their own "needs you" toast can stay quiet. */
const willBeTold = (taskId: ID) => [...waiting.values()].some((queue) => queue.updates.some((u) => u.taskId === taskId))

function scheduleUpdates(projectId: ID) {
  const queue = waiting.get(projectId)
  if (!queue) return
  window.clearTimeout(queue.timer)
  if (!queue.updates.length) return
  const delay = Math.min(SETTLE_MS, Math.max(0, queue.since + MAX_WAIT_MS - Date.now()))
  queue.timer = window.setTimeout(() => flushUpdates(projectId), delay)
}

function flushUpdates(projectId: ID) {
  // Mid-turn, the updates wait for the turn to end (its `done` reschedules them).
  if (turnIn(projectId).turnId || [...updateTurns.values()].some((t) => t.projectId === projectId && !t.cancelled)) return
  const queue = waiting.get(projectId)
  waiting.delete(projectId)
  const updates = stillStanding(queue?.updates ?? [], milestones)
  if (!updates.length) return
  if (needsDelegate(updates, !!setupContext(useScop.getState()))) void sendUpdates(projectId, updates)
  else tellPlainly(projectId, updates)
}

/** Updates Scop posts itself, as the Delegate's message with a card per task, without a Delegate turn (needsDelegate). */
function tellPlainly(projectId: ID, updates: TaskUpdate[]) {
  const turnId = newId()
  bindTurn(turnId, projectId)
  startUpdateReply(turnId, updates)
  updateReply(turnId, (m) => ({ ...m, text: plainUpdates(updates) }))
  announce(projectId, replyText(turnId))
}

/** Takes the project's updates waiting to be told, including those of an update turn your message interrupts. */
function takeUpdatesForTurn(projectId: ID): TaskUpdate[] {
  const queue = waiting.get(projectId)
  window.clearTimeout(queue?.timer)
  waiting.delete(projectId)
  let updates = queue?.updates ?? []
  for (const [turnId, turn] of updateTurns) {
    if (turn.cancelled || turn.projectId !== projectId) continue
    turn.cancelled = true
    // Once the Delegate has said something, the update was told; otherwise it goes with your message.
    if (!replyText(turnId)) updates = mergeUpdates(turn.updates, updates)
  }
  return stillStanding(updates, milestones)
}

async function sendUpdates(projectId: ID, updates: TaskUpdate[]): Promise<void> {
  const state = useScop.getState()
  const turnId = newId()
  bindTurn(turnId, projectId)
  const turn: UpdateTurn = { projectId, updates }
  updateTurns.set(turnId, turn)
  try {
    await bridge.delegate.send({
      ...turnBasics(state, projectId, turnId, conversationHistory(state, projectId)),
      text: '',
      updates,
    })
  } catch (error) {
    finishUpdate(turnId, turn, error instanceof Error ? error.message : String(error))
  }
}

/** The update's message, with a ticket card for each task it is about. */
function startUpdateReply(turnId: ID, updates: TaskUpdate[]) {
  updateReply(turnId, (m) => ({ ...m, update: true, taskRefs: [...new Set([...updates.map((u) => u.taskId), ...(m.taskRefs ?? [])])] }))
}

/**
 * The Delegate said its piece. If it couldn't (no Claude Code, an error), Scop says it plainly
 * instead, since the news matters more than the voice.
 */
function finishUpdate(turnId: ID, { projectId, updates }: UpdateTurn, error?: string) {
  updateTurns.delete(turnId)
  const said = replyText(turnId)
  if (!said || error) {
    const fallback = plainUpdates(stillStanding(updates, milestones))
    if (!fallback && !said) return scheduleUpdates(projectId)
    startUpdateReply(turnId, updates)
    if (!said) updateReply(turnId, (m) => ({ ...m, text: fallback }))
  }
  announce(projectId, replyText(turnId))
  scheduleUpdates(projectId)
}

/** Whether you're looking at the project's Delegate right now: open, and not waiting at the maps' edge (state/strip.ts). */
const seeing = (state: Pick<ScopState, 'delegateOpen' | 'activeProjectId'>, projectId: ID) =>
  state.delegateOpen && state.activeProjectId === projectId && !isParked('delegate')

/**
 * Something a project's Delegate said that you didn't see said. Unless you're looking at that
 * project's Delegate: a mark on its launcher or project and a toast; with Scop in the background,
 * a notification. Both name the project when there are several. A deleted project's goes unsaid.
 */
function announce(projectId: ID, text: string) {
  const state = useScop.getState()
  const project = state.projects.find((p) => p.id === projectId)
  if (!project) return
  const title = state.projects.length > 1 ? `Delegate · ${project.name}` : 'Delegate'
  const body = preview(text)
  void bridge.delegate.notify({ title, body, projectId }).catch(() => undefined)
  if (seeing(state, projectId)) return
  useUnread.setState((s) => ({ [projectId]: (s[projectId] ?? 0) + 1 }))
  // Another project's news gets a way there; your own project's Delegate is a ⌘J away.
  const elsewhere = projectId !== state.activeProjectId
  const action = elsewhere ? createElement(Button, { size: 'sm', variant: 'secondary', onClick: () => revealDelegate(projectId) }, 'Open') : undefined
  updateToasts.set(projectId, [...(updateToasts.get(projectId) ?? []), toast({ title, body, action }, 6000)])
}

/** Toasts of each project's updates, taken down when you open that project's Delegate and see the update itself. */
const updateToasts = new Map<ID, string[]>()

/** A deleted project's Delegate has nothing more to say: its marks, toasts and news not told yet go. */
function forgetDeleted(state: ScopState) {
  const live = new Set(state.projects.map((p) => p.id))
  for (const projectId of [...Object.keys(useUnread.getState()), ...waiting.keys()]) {
    if (live.has(projectId)) continue
    markSeen(projectId)
    window.clearTimeout(waiting.get(projectId)?.timer)
    waiting.delete(projectId)
  }
}

/** You're looking at the project's Delegate: its news is seen. */
function markSeen(projectId: ID) {
  useUnread.setState((s) => {
    const { [projectId]: _seen, ...rest } = s
    return rest
  }, true)
  updateToasts.get(projectId)?.forEach(dismissToast)
  updateToasts.delete(projectId)
}

function preview(markdown: string): string {
  const plain = markdown.replace(/[*_`#>]/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/\s+/g, ' ').trim()
  return plain.length > PREVIEW_CHARS ? `${plain.slice(0, PREVIEW_CHARS).trimEnd()}…` : plain
}

/** What each turn you started has done so far, by turn id: kept on its reply when it ends (work.ts). */
const turnWork = new Map<ID, { started: number; steps: string[]; reads: number; searches: number }>()

/** Folds a finished turn's work into a line above its reply, when there was work worth telling. */
function keepWork(turnId: ID) {
  const work = turnWork.get(turnId)
  turnWork.delete(turnId)
  if (!work || !delegateMessage(replyId(turnId))) return
  const kept = { ms: Date.now() - work.started, steps: work.steps, reads: work.reads, searches: work.searches }
  if (worthTelling(kept)) updateReply(turnId, (m) => ({ ...m, work: kept }))
}

async function runTool(event: Extract<DelegateEvent, { type: 'tool-call' }>) {
  const work = turnWork.get(event.turnId)
  if (work && event.call.tool === 'read_note') work.reads++
  if (work && event.call.tool === 'search_notes') work.searches++
  const files = delegateMessage(event.turnId)?.attachments ?? []
  const peer = peerTurns.get(event.turnId)
  const ctx: ToolContext = { turnId: event.turnId, projectId: event.projectId, files, messageDelegate, ...(peer && (peer.asker === 'task' ? { fromTask: peer.from.key } : { from: peer.from })) }
  // Answering another Delegate or a task, a turn only reads and files work: its message is never the user's permission.
  const refusal = peer && peerToolRefusal(event.call, peer.asker)
  const run = refusal ? Promise.resolve({ ok: false, text: refusal, taskId: undefined }) : runDelegateTool(event.call, ctx)
  const result = await run.catch((error: unknown) => ({
    ok: false,
    text: error instanceof Error ? error.message : String(error),
    taskId: undefined,
  }))
  const { taskId } = result
  if (taskId) updateReply(event.turnId, (m) => ({ ...m, taskRefs: m.taskRefs?.includes(taskId) ? m.taskRefs : [...(m.taskRefs ?? []), taskId] }))
  await bridge.delegate.respond(event.callId, result)
}

const projectSummary = (project: ScopState['projects'][number]): DelegateProject => ({
  id: project.id,
  key: project.key,
  name: project.name,
  repoPath: project.repoPath,
  statuses: project.statuses.map(({ name, category, instructions }) => ({ name, category, ...(instructions?.trim() && { instructions: instructions.trim() }) })),
  labels: project.labels.map((l) => l.name),
  maps: project.maps.map((m) => m.name),
  skillsMaps: project.maps.filter((m) => m.kind === 'skills').map((m) => m.name),
})

/** What the user is looking at, in words, so "this task" means something. */
function viewing(state: ScopState): string {
  const project = state.projects.find((p) => p.id === state.activeProjectId)
  const { view } = state
  switch (view.kind) {
    case 'task': {
      const task = state.tasks.find((t) => t.id === view.taskId)
      return task && project ? `task ${taskKey(project, task)} "${task.title}"` : 'a task'
    }
    case 'maps': {
      const map = project?.maps.find((m) => m.id === view.mapId)
      return map ? `the mind map ${map.name}${view.path ? `, note ${view.path}` : ''}` : 'the mind maps'
    }
    case 'settings':
      return `settings (${view.section ?? 'general'})`
    case 'review': {
      const task = state.tasks.find((t) => t.id === view.taskId)
      return task && project ? `the code review of ${taskKey(project, task)} "${task.title}"` : 'a code review'
    }
    default:
      return `the ${view.kind} of ${project?.name ?? 'the project'}`
  }
}

/* ───────── Other Delegates ───────── */

/**
 * A project's Delegate can message another project's (src/shared/delegate-peers.ts for the rules).
 * Scop puts the message in the other conversation, attributed to the sender's Delegate, wakes that
 * Delegate for one turn, and hands its reply back as the tool's result. The sender's reply shows
 * the exchange too, so the user sees who said what in both conversations.
 */

interface PeerTurn {
  /** The asking project, or the asking task (its key and title). */
  from: { key: string; name: string }
  asker: Asker
  finish: (error?: string) => void
}

/** Turns answering another Delegate or a task's agent, by turn id. */
const peerTurns = new Map<ID, PeerTurn>()
/** How many messages each turn sent other Delegates. */
const sentByTurn = new Map<ID, number>()
/** Projects whose Delegate is waiting on another's answer, with how many answers. */
const asking = new Map<ID, number>()

/** What started a turn: your message (its id is the turn's), another Delegate, or Scop (updates, setup). */
function originOf(turnId: ID): TurnOrigin {
  const peer = peerTurns.get(turnId)
  if (peer) return peer.asker === 'task' ? 'task' : 'peer'
  const message = delegateMessage(turnId)
  return message?.author === 'user' ? 'user' : 'auto'
}

async function messageDelegate(args: { projectKey: string; message: string }, ctx: ToolContext) {
  const state = useScop.getState()
  const from = state.projects.find((p) => p.id === ctx.projectId)
  const to = findProject(args.projectKey)
  const text = args.message.trim()
  if (!from) return { ok: false, text: 'This conversation’s project is gone.' }
  if (!to) return { ok: false, text: `There is no project "${args.projectKey}". Projects: ${state.projects.map((p) => p.key).join(', ')}.` }
  const refusal = peerRefusal({
    origin: originOf(ctx.turnId),
    fromProjectId: from.id,
    to: { id: to.id },
    sent: sentByTurn.get(ctx.turnId) ?? 0,
    toIsAsking: (asking.get(to.id) ?? 0) > 0,
    text,
  })
  if (refusal) return { ok: false, text: refusal }

  sentByTurn.set(ctx.turnId, (sentByTurn.get(ctx.turnId) ?? 0) + 1)
  const exchange: DelegateExchange = { id: newId(), projectId: to.id, text, state: 'waiting' }
  const setExchange = (patch: Partial<DelegateExchange>) =>
    updateReply(ctx.turnId, (m) => ({ ...m, exchanges: (m.exchanges ?? []).map((e) => (e.id === exchange.id ? { ...e, ...patch } : e)) }))
  updateReply(ctx.turnId, (m) => ({ ...m, exchanges: [...(m.exchanges ?? []), exchange] }))
  asking.set(ctx.projectId, (asking.get(ctx.projectId) ?? 0) + 1)
  try {
    if (!(await whenFree(to.id))) {
      const error = `The ${to.name} Delegate stayed busy, so the message wasn’t sent.`
      setExchange({ state: 'failed', error })
      return { ok: false, text: `${error} Try once more later, or do it yourself.` }
    }
    const answer = await askDelegate(to, { asker: 'delegate', from: { key: from.key, name: from.name }, message: { from: from.id }, request: { peer: { projectKey: from.key, projectName: from.name, text } } }, text)
    if (!answer.text) {
      setExchange({ state: 'failed', error: answer.error })
      return { ok: false, text: `The ${to.name} Delegate didn’t answer: ${answer.error}` }
    }
    setExchange({ state: 'answered', reply: clipReply(answer.text) })
    // What it filed or acted on shows as tickets under your reply too.
    if (answer.taskRefs.length) updateReply(ctx.turnId, (m) => ({ ...m, taskRefs: [...new Set([...(m.taskRefs ?? []), ...answer.taskRefs])] }))
    return { ok: true, text: replyForSender(to, answer.text) }
  } finally {
    asking.set(ctx.projectId, (asking.get(ctx.projectId) ?? 1) - 1)
  }
}

/** Whether a project's Delegate is mid-turn: talking to you, telling updates or answering a Delegate. */
const isBusy = (projectId: ID) => !!turnIn(projectId).turnId || [...updateTurns.values()].some((t) => t.projectId === projectId && !t.cancelled)

/** Resolves true once the project's Delegate is free, or false after PEER_LIMITS.waitMs. Never cuts into your conversation. */
function whenFree(projectId: ID): Promise<boolean> {
  if (!isBusy(projectId)) return Promise.resolve(true)
  const started = Date.now()
  return new Promise((resolve) => {
    const timer = window.setInterval(() => {
      if (!useScop.getState().projects.some((p) => p.id === projectId)) return done(false)
      if (!isBusy(projectId)) return done(true)
      if (Date.now() - started > PEER_LIMITS.waitMs) done(false)
    }, 400)
    const done = (free: boolean) => {
      window.clearInterval(timer)
      resolve(free)
    }
  })
}

/** Who is asking a Delegate, and how the message and the turn say so. */
interface Asking {
  asker: Asker
  from: { key: string; name: string }
  /** Marks the message in the conversation as the asker's. */
  message: Pick<DelegateMessage, 'from' | 'fromTask'>
  /** What the turn carries instead of a message from the user. */
  request: Pick<DelegateRequest, 'peer' | 'task'>
}

/**
 * Wakes `to`'s Delegate with the message: it shows in that conversation as the asker's (another
 * project's Delegate, or a task), and the turn runs like any other there (you see it working if you
 * open it). Resolves with its reply, or why there is none: stopped after PEER_LIMITS.answerMs, or cut
 * off by your own message to it.
 */
function askDelegate(to: Project, asking: Asking, text: string): Promise<{ text: string; error?: string; taskRefs: ID[] }> {
  const state = useScop.getState()
  const turnId = newId()
  const history = conversationHistory(state, to.id)
  bindTurn(turnId, to.id)
  state.appendDelegateMessage(to.id, { id: turnId, author: 'delegate', ...asking.message, text, createdAt: now() })
  setTurn(to.id, { turnId, activity: 'Thinking' })
  return new Promise((resolve) => {
    let timedOut = false
    const timer = window.setTimeout(() => {
      timedOut = true
      // Only ever this turn: if you've started talking to that Delegate since, yours carries on.
      if (turnIn(to.id).turnId === turnId) void bridge.delegate.stop(to.id)
    }, PEER_LIMITS.answerMs)
    peerTurns.set(turnId, {
      from: asking.from,
      asker: asking.asker,
      finish(error) {
        window.clearTimeout(timer)
        const reply = delegateMessage(replyId(turnId))
        const said = reply?.text.trim() ?? ''
        const why = error ?? (timedOut ? 'it took too long, so Tanomu stopped it.' : said ? undefined : 'it was interrupted before it answered.')
        resolve({ text: error ? '' : said, error: why, taskRefs: reply?.taskRefs ?? [] })
      },
    })
    bridge.delegate
      .send({ ...turnBasics(state, to.id, turnId, history), text: '', setup: undefined, ...asking.request })
      .catch((error: unknown) => handleEvent({ type: 'done', turnId, projectId: to.id, error: error instanceof Error ? error.message : String(error) }))
  })
}

/* ───────── Tasks ───────── */

/**
 * A task's agent messaged its project's Delegate (src/shared/delegate-tasks.ts; main checked the
 * guards). Scop waits for the Delegate to be free, wakes it with the message under the task's key,
 * and returns its reply, with the tasks it filed or acted on, for main to hand to the agent.
 */
async function answerTask(event: Extract<DelegateEvent, { type: 'task-message' }>): Promise<void> {
  const result = await taskAnswer(event.projectId, event.message).catch((error: unknown) => ({ ok: false, text: error instanceof Error ? error.message : String(error) }))
  await bridge.delegate.respond(event.callId, result)
}

async function taskAnswer(projectId: ID, message: TaskMessage): Promise<DelegateToolResult> {
  const project = useScop.getState().projects.find((p) => p.id === projectId)
  if (!project) return { ok: false, text: 'This task’s project is gone.' }
  if (!(await whenFree(project.id))) return { ok: false, text: 'The Delegate stayed busy (the user is talking to it), so the message wasn’t sent. Carry on, and try once more later or put it in your final note.' }
  const answer = await askDelegate(project, { asker: 'task', from: { key: message.taskKey, name: message.taskTitle }, message: { fromTask: message.taskId }, request: { task: message } }, message.text)
  if (!answer.text) return { ok: false, text: answer.error ?? 'it didn’t answer.' }
  return { ok: true, text: replyForTask(answer.text), ...(answer.taskRefs.length && { taskRefs: answer.taskRefs }) }
}

/* ───────── Questions ───────── */

/** Question entries the user has been told about this session. */
const announced = new Set<ID>()

/** A toast for each new question, unless its project's Delegate is open; the inbox itself reads from the tasks. */
function announceQuestions(state: ScopState, quietly: boolean) {
  for (const question of newQuestions(state.tasks, state.projects, announced)) {
    announced.add(question.entryId)
    const task = state.tasks.find((t) => t.id === question.taskId)!
    if (quietly || seeing(state, task.projectId) || willBeTold(question.taskId)) continue
    const project = state.projects.find((p) => p.id === task.projectId)!
    toast({ title: `${taskKey(project, task)} needs you`, body: task.title })
  }
}

/* ───────── Wiring ───────── */

/** You opened the menu bar panel and saw what the Delegate of the project you're in posted: its mark and toasts go. */
export const delegateSeen = owned('delegate.seen', () => markSeen(useScop.getState().activeProjectId))

let started = false

/**
 * Connects the Delegates to the bridge and starts the questions watcher. Runs
 * once for the app's lifetime, whether or not the Delegate is open.
 */
export function startDelegate(): void {
  // The menu bar panel shows the Delegate; the main window is the one that listens to it.
  if (started || isPanel) return
  started = true
  bridge.delegate.onEvent(handleEvent)
  // Questions already waiting at launch are in the inbox; only new ones toast.
  if (BOARD_ENABLED) {
    watchTasks(useScop.getState(), true)
    announceQuestions(useScop.getState(), true)
  }
  // Queues left from before a restart go now; later ones go as each turn ends.
  deliverDelegateQueues()
  useTurns.subscribe(deliverDelegateQueues)
  useQueueHolds.subscribe(deliverDelegateQueues)
  // Sliding back to a Delegate that waited at the edge shows what it said meanwhile.
  useStrip.subscribe((strip, before) => {
    const { delegateOpen, activeProjectId } = useScop.getState()
    if (delegateOpen && parkedEnd(before) === 'delegate' && parkedEnd(strip) !== 'delegate') markSeen(activeProjectId)
  })
  useScop.subscribe((state, previous) => {
    if (state.projects !== previous.projects) deliverDelegateQueues()
    // Opening the Delegate, or switching project with it open, shows that project's conversation.
    if (state.delegateOpen && !seeing(previous, state.activeProjectId)) markSeen(state.activeProjectId)
    if (state.projects !== previous.projects) forgetDeleted(state)
    // Without the board (shared/product), tasks left from before never wake the Delegate or toast a question.
    if (!BOARD_ENABLED || state.tasks === previous.tasks) return
    // A workspace loading in (no tasks before) brings old questions, not new ones.
    const loading = previous.tasks.length === 0
    watchTasks(state, loading)
    announceQuestions(state, loading)
  })
}

/** For the app shell: keeps the Delegates listening from the first render. */
export function useDelegateWatcher(): void {
  useEffect(startDelegate, [])
}

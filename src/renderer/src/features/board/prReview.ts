import { prFeedbackBrief, prReviewModeOf, type PrComment, type PrEvent, type PrWatchTarget, type TaskPullRequest } from '@shared/pull-requests'
import { postedPrUrl } from './taskPr'
import type { ID, Task, ThreadEntry } from '@shared/types'
import { bridge } from '@/bridge'
import { newId, now } from '@/state/ids'
import { useScop, type ScopState } from '@/state/store'
import { briefAgent } from './agentActions'
import { isAgentBusy, statusById, statusOfCategory } from './taskMeta'

/**
 * The PR review stage. A task in Review whose branch has a pull request is
 * watched on GitHub; reviewers' comments land in its thread, and depending on
 * Settings › PR reviews either go to the agent at once (it fixes, pushes, replies
 * and resolves each) or wait for your Fix or Skip.
 */

export type PrCommentEntry = Extract<ThreadEntry, { kind: 'pr-comment' }>

/** Starts watching and keeps the watched set in step with the board. Called once at launch. */
export function startPrWatching(): void {
  bridge.pr.onEvent(applyPrEvent)
  let last = ''
  const sync = (state: ScopState) => {
    const targets = watchTargets(state)
    const key = JSON.stringify(targets)
    if (key === last) return
    last = key
    bridge.pr.watch(targets).catch(() => undefined)
  }
  useScop.subscribe(sync)
  sync(useScop.getState())
}

/**
 * Which tasks to watch: those whose PR is open (wherever they are on the board,
 * except back in the Inbox or canceled), and tasks in Review that may have just
 * opened one, found by their branch or a PR link in the thread.
 */
export function watchTargets(state: Pick<ScopState, 'tasks' | 'projects' | 'settings'>): PrWatchTarget[] {
  if (prReviewModeOf(state.settings) === 'off') return []
  const targets: PrWatchTarget[] = []
  for (const task of state.tasks) {
    const project = state.projects.find((p) => p.id === task.projectId)
    const category = project && statusById(project, task.statusId)?.category
    if (!project || !category) continue
    const open = task.pr?.state === 'OPEN' && category !== 'backlog' && category !== 'todo' && category !== 'canceled'
    const looking = !task.pr && category === 'review'
    if (!open && !looking) continue
    const cwd = task.workspace.worktree?.path ?? task.workspace.cwd ?? project.repoPath ?? ''
    const branch = task.workspace.worktree?.branch
    const url = task.pr?.url ?? postedPrUrl(task)
    // Without a branch of its own, only a link says which PR is the task's.
    if (!url && !(branch && cwd)) continue
    targets.push({ taskId: task.id, cwd, branch, url })
  }
  return targets
}

export const prCommentsOf = (task: Task): PrCommentEntry[] => task.thread.filter((e): e is PrCommentEntry => e.kind === 'pr-comment')

/* ───────── Events ───────── */

export function applyPrEvent(event: PrEvent): void {
  const store = useScop.getState()
  const task = store.tasks.find((t) => t.id === event.taskId)
  const project = task && store.projects.find((p) => p.id === task.projectId)
  if (!task || !project) return

  if (event.type === 'problem') {
    store.appendEntry(task.id, { kind: 'event', id: newId(), createdAt: now(), text: event.message, tone: 'warning', ...(event.fix && { fix: event.fix }) })
    return
  }

  const previous = task.pr
  const pr: TaskPullRequest = { ...event.pr, trackedSince: previous?.trackedSince ?? now(), checkedAt: now() }
  const link = `[#${pr.number}](${pr.url})`
  const notes: ThreadEntry[] = []
  const note = (text: string, tone: 'neutral' | 'success' | 'warning' = 'neutral') => notes.push({ kind: 'event', id: newId(), createdAt: now(), text, tone })

  if (!previous && pr.state === 'OPEN') note(`Watching pull request ${link} for review comments.`)
  if (previous?.state === 'OPEN' && pr.state === 'MERGED') note(`Pull request ${link} was merged.`, 'success')
  if (previous?.state === 'OPEN' && pr.state === 'CLOSED') note(`Pull request ${link} was closed without merging.`, 'warning')
  if (previous && previous.reviewDecision !== 'APPROVED' && pr.reviewDecision === 'APPROVED') note(`Pull request ${link} was approved.`, 'success')

  const comments = prCommentsOf(task)
  const known = new Set(comments.map((c) => c.key))
  let counter = comments.reduce((max, c) => Math.max(max, c.ref), 0)
  const arrived: ThreadEntry[] =
    pr.state === 'OPEN'
      ? event.feedback
          .filter((f) => !known.has(f.key))
          .map((f) => ({ kind: 'pr-comment', id: newId(), ...f, ref: ++counter, prNumber: pr.number, state: 'pending' }) satisfies PrCommentEntry)
      : []

  // A thread someone resolved on GitHub before it was acted on needs nothing more.
  const openThreads = new Set(event.feedback.flatMap((f) => (f.threadId ? [f.threadId] : [])))
  const undecided = new Set<PrComment['state']>(['pending', 'asking', 'approved'])
  const thread = task.thread.map((e) =>
    e.kind === 'pr-comment' && e.source === 'thread' && undecided.has(e.state) && e.threadId && !openThreads.has(e.threadId) ? { ...e, state: 'resolved' as const } : e,
  )

  store.updateTask(task.id, { pr, thread: [...thread, ...notes, ...arrived] })
  if (pr.state === 'MERGED' && statusById(project, task.statusId)?.category === 'review') {
    const done = statusOfCategory(project, 'done')
    if (done) store.setTaskStatus(task.id, done.id, 'agent')
  }
  dispatchPrComments(task.id)
}

/* ───────── Acting on comments ───────── */

/**
 * Moves the task's comments along. Nothing happens while its agent is working;
 * the next check (every minute) tries again. In "ask" new comments wait for you
 * and the task waits in Needs you; once none is left to decide, the ones you
 * said Fix go to the agent together. In "auto" comments go straight to the
 * agent, except those from people without write access, which wait for you.
 */
export function dispatchPrComments(taskId: ID): void {
  const store = useScop.getState()
  const task = store.tasks.find((t) => t.id === taskId)
  const project = task && store.projects.find((p) => p.id === task.projectId)
  if (!task?.pr || !project || isAgentBusy(task) || task.pr.state !== 'OPEN') return
  const mode = prReviewModeOf(store.settings)
  if (mode === 'off') return
  const comments = prCommentsOf(task)

  // In "ask" every new comment waits for you; otherwise only those from people who can't push to the repo.
  const needsCall = (c: PrCommentEntry) => c.state === 'pending' && (mode === 'ask' || !!c.outsider)
  const pending = comments.filter(needsCall)
  if (pending.length) {
    setStates(taskId, pending, 'asking')
    const input = statusOfCategory(project, 'input')
    if (input) store.setTaskStatus(taskId, input.id, 'agent')
    const count = pending.length === 1 ? 'A reviewer comment' : `${pending.length} reviewer comments`
    const why = mode === 'ask' ? '' : ' They come from someone without write access to the repository, so Tanomu didn’t send them on its own.'
    store.appendEntry(taskId, { kind: 'event', id: newId(), createdAt: now(), text: `${count} on ${prLink(task.pr)} need your call: Fix or Skip.${why}`, tone: mode === 'ask' ? 'neutral' : 'warning' })
  }
  // In "ask" the ones you said Fix go together once nothing is left to decide; otherwise the rest go now.
  if (mode === 'ask' && (comments.some((c) => c.state === 'asking') || pending.length)) return

  const ready = comments.filter((c) => c.state === 'approved' || (mode === 'auto' && !c.outsider && (c.state === 'pending' || c.state === 'asking')))
  if (!ready.length) return
  setStates(taskId, ready, 'sent')
  const count = ready.length === 1 ? 'the review comment' : `${ready.length} review comments`
  store.appendEntry(taskId, { kind: 'event', id: newId(), createdAt: now(), text: `Sent ${count} on ${prLink(task.pr)} to the agent to fix and resolve.`, tone: 'neutral' })
  void briefAgent(taskId, prFeedbackBrief(task.pr, ready))
}

/** Your answer to one comment in "ask": fix it, or leave it alone. */
export function decidePrComment(taskId: ID, entryId: ID, decision: 'fix' | 'skip'): void {
  const store = useScop.getState()
  const task = store.tasks.find((t) => t.id === taskId)
  const comment = task && prCommentsOf(task).find((c) => c.id === entryId)
  if (!task || !comment || (comment.state !== 'asking' && comment.state !== 'pending')) return
  setStates(taskId, [comment], decision === 'fix' ? 'approved' : 'skipped')

  const after = prCommentsOf(useScop.getState().tasks.find((t) => t.id === taskId)!)
  if (after.some((c) => c.state === 'asking' || c.state === 'pending')) return
  if (after.some((c) => c.state === 'approved')) return dispatchPrComments(taskId)
  // Everything skipped: back to waiting on reviewers.
  const project = store.projects.find((p) => p.id === task.projectId)
  const review = project && statusOfCategory(project, 'review')
  if (project && review && statusById(project, task.statusId)?.category === 'input') store.setTaskStatus(taskId, review.id, 'user')
}

/** The comment the Fix and Skip keys act on: the oldest one waiting. */
export const nextPrQuestion = (task: Task | undefined): PrCommentEntry | undefined => task && prCommentsOf(task).find((c) => c.state === 'asking')

function setStates(taskId: ID, comments: PrCommentEntry[], state: PrComment['state']) {
  const ids = new Set(comments.map((c) => c.id))
  const store = useScop.getState()
  const task = store.tasks.find((t) => t.id === taskId)
  if (!task) return
  store.updateTask(taskId, { thread: task.thread.map((e) => (e.kind === 'pr-comment' && ids.has(e.id) ? { ...e, state } : e)) })
}

const prLink = (pr: { number: number; url: string }) => `[#${pr.number}](${pr.url})`


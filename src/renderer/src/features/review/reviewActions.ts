import type { ID, ReviewComment, Task, TaskReview } from '@shared/types'
import { isOwnPr } from '@shared/approval'
import { isPaneNarrow, isPeeking, peekPane, toast, togglePane } from '@/ds'
import { newId, now } from '@/state/ids'
import { useScop } from '@/state/store'
import { approveTask, talkInReview } from '@/features/board/agentActions'
import { anchorText, sideLines } from './anchor'
import { askPrompt, commentReplies, openInOrder, reviewPrompt } from './comments'
import { cursorRange, extendCursor, firstChangeRun, lineRows, rowOf, stepCursor, switchSide, type LineCursor, type LineRow, type Side, type Spot } from './lineCursor'
import { useReview, type Draft } from './reviewStore'
import { diffTargetOf } from './session'
import { scrollSpy } from './scrollAnchor'
import { saveViewed, viewedState } from './viewed'

/**
 * What you do in a review: open and leave it, move through files and hunks,
 * write comments, send them to the agent in one batch, approve. The keyboard
 * commands (reviewCommands.ts) and the screen's buttons both call these.
 */

const state = () => useScop.getState()
const taskOf = (taskId: ID) => state().tasks.find((t) => t.id === taskId)

/** The task whose review is open, if one is. */
export function openReviewTask(): Task | undefined {
  const view = state().view
  return view.kind === 'review' ? taskOf(view.taskId) : undefined
}

/** Whether a task has a review page: a diff to read, or finished work to judge (its brief, or a card in Review). */
export function canReview(task: Task): boolean {
  const project = state().projects.find((p) => p.id === task.projectId)
  if (!project) return false
  const category = project.statuses.find((s) => s.id === task.statusId)?.category
  return !!diffTargetOf(task, project) || !!task.review?.brief || category === 'review'
}

/** Opens the task's review; with a diff material, on that diff instead of the task's own. */
export function openReview(taskId: ID, material?: ID): void {
  const view = state().view
  const from = view.kind === 'review' ? view.from : view.kind === 'task' ? 'task' : 'board'
  state().navigate({ kind: 'review', taskId, from, ...(material && { material }) })
}

/** Back to where the review was opened from. */
export function closeReview(): void {
  const view = state().view
  if (view.kind !== 'review') return
  state().navigate(view.from === 'task' ? { kind: 'task', taskId: view.taskId } : { kind: 'board' })
}

/* ───────── Moving around ───────── */

/** j/k: the next or previous file, scrolled to its top. */
export function stepFile(delta: 1 | -1): void {
  const { changes, selectedPath } = useReview.getState()
  const paths = changes?.files.map((f) => f.path) ?? []
  if (!paths.length) return
  const index = selectedPath ? paths.indexOf(selectedPath) : -1
  const next = paths[Math.max(0, Math.min(paths.length - 1, index + delta))]
  selectFile(next)
}

export function selectFile(path: string): void {
  useReview.setState({ selectedPath: path, cursor: { path, hunk: -1 } })
  requestAnimationFrame(() => scrollToElement(document.querySelector(`[data-file="${CSS.escape(path)}"]`), 'start'))
}

/** n/p: the next or previous hunk, across files, in reading order. */
export function stepHunk(delta: 1 | -1): void {
  const { changes, files, folded, cursor } = useReview.getState()
  const stops = (changes?.files ?? []).flatMap((file) => {
    if (folded[file.path]) return []
    const diff = files[file.path]?.diff
    // A diff not loaded yet (it loads as it scrolls into view) is one stop at its header; landing there loads it.
    if (!diff) return file.binary || file.large ? [] : [{ path: file.path, hunk: -1 }]
    return Array.from({ length: diff.hunks.length }, (_, hunk) => ({ path: file.path, hunk }))
  })
  if (!stops.length) return
  const at = cursor ? stops.findIndex((s) => s.path === cursor.path && s.hunk === cursor.hunk) : -1
  let next: (typeof stops)[number] | undefined
  if (at !== -1) next = stops[Math.max(0, Math.min(stops.length - 1, at + delta))]
  else {
    // On a file header (or nowhere): the first hunk of that file going down, the last of the one before going up.
    const fileIndex = cursor ? stops.findIndex((s) => s.path === cursor.path) : -1
    next = delta === 1 ? stops[Math.max(0, fileIndex)] : stops[Math.max(0, fileIndex - 1)]
  }
  if (!next) return
  useReview.setState({ cursor: next, selectedPath: next.path, lineCursor: undefined })
  const selector = next.hunk === -1 ? `[data-file="${CSS.escape(next.path)}"]` : `[data-hunk="${CSS.escape(`${next.path}#${next.hunk}`)}"]`
  requestAnimationFrame(() => scrollToElement(document.querySelector(selector), next.hunk === -1 ? 'start' : 'center'))
}

function scrollToElement(element: Element | null, block: ScrollLogicalPosition) {
  if (!element) return
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  // A long way off (a big change), glide and you'd watch hundreds of files fly past: jump.
  const pane = element.closest('.review-diff__scroll')
  const far = !!pane && Math.abs(element.getBoundingClientRect().top - pane.getBoundingClientRect().top) > pane.clientHeight * 3
  element.scrollIntoView({ block, behavior: reduced || far ? 'instant' : 'smooth' })
}

/* ───────── The focused line ───────── */

let rowsCache: { key: unknown[]; rows: LineRow[] } | undefined

/** The rows ↑/↓ move through, as the diff is drawn now. */
function currentRows(): LineRow[] {
  const { changes, files, folded, layout } = useReview.getState()
  const key = [changes, files, folded, layout]
  if (rowsCache?.key.every((k, i) => k === key[i])) return rowsCache.rows
  const rows = lineRows((changes?.files ?? []).map((f) => ({ path: f.path, diff: files[f.path]?.diff, folded: folded[f.path] })), layout)
  rowsCache = { key, rows }
  return rows
}

/** Room for a file's sticky header at the top of the pane. */
const STICKY_HEADER = 44

const lineElement = (spot: Spot & { path: string }) =>
  document.querySelector<HTMLElement>(`.review-diff__scroll [data-path="${CSS.escape(spot.path)}"][data-side="${spot.side}"][data-line="${spot.no}"]`)

function inView(element: Element | null): boolean {
  const pane = element?.closest('.review-diff__scroll')
  if (!element || !pane) return false
  const box = element.getBoundingClientRect()
  const view = pane.getBoundingClientRect()
  return box.bottom > view.top + STICKY_HEADER && box.top < view.bottom
}

/** Where ↑/↓ start when no focused line is on screen: the change n/p is on if it shows, else the line at the top of the pane. */
function startingLine(rows: LineRow[]): LineCursor | undefined {
  const { cursor } = useReview.getState()
  if (cursor && cursor.hunk >= 0 && inView(document.querySelector(`[data-hunk="${CSS.escape(`${cursor.path}#${cursor.hunk}`)}"]`))) {
    const inHunk = rows.filter((r) => r.path === cursor.path && r.hunk === cursor.hunk)
    const row = inHunk.find((r) => r.changed) ?? inHunk[0]
    const spot = row && (row.spots.find((s) => s.side === 'new') ?? row.spots[0])
    if (row && spot) return { path: row.path, ...spot, anchor: spot.no }
  }
  const pane = document.querySelector('.review-diff__scroll')
  if (!pane) return undefined
  const top = pane.getBoundingClientRect().top + STICKY_HEADER
  const lines = pane.querySelectorAll<HTMLElement>('[data-line][data-side]')
  // Lines are in reading order, so their bottoms only grow: find the first one below the header.
  let lo = 0
  let hi = lines.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (lines[mid].getBoundingClientRect().bottom > top) hi = mid
    else lo = mid + 1
  }
  for (let i = lo; i < lines.length; i++) {
    const { path, side, line } = lines[i].dataset
    const spot = { path: path!, side: side as Side, no: Number(line) }
    if (rowOf(rows, spot) !== -1) return { ...spot, anchor: spot.no }
  }
  return undefined
}

function setLineCursor(next: LineCursor, scroll: boolean) {
  const rows = currentRows()
  const row = rows[rowOf(rows, next)]
  useReview.setState({ lineCursor: next, selectedPath: next.path, ...(row && { cursor: { path: next.path, hunk: row.hunk } }) })
  if (scroll) requestAnimationFrame(() => lineElement(next)?.scrollIntoView({ block: 'nearest' }))
}

/** The focused line still shows where it was: on screen, and in the diff. */
function liveCursor(rows: LineRow[]): LineCursor | undefined {
  const { lineCursor } = useReview.getState()
  return lineCursor && rowOf(rows, lineCursor) !== -1 && inView(lineElement(lineCursor)) ? lineCursor : undefined
}

/** ↑/↓ move the focused line; with ⇧ the range grows from where it started. The first press picks the line at the top of what you're reading. */
export function moveLine(delta: 1 | -1, extend = false): void {
  const rows = currentRows()
  const current = liveCursor(rows)
  const next = current ? (extend ? extendCursor(rows, current, delta) : stepCursor(rows, current, delta)) : startingLine(rows)
  if (next) setLineCursor(next, true)
}

/** ←/→ side by side: the focused line moves to the other cell of its row. */
export function moveLineSide(side: Side): void {
  const rows = currentRows()
  const current = liveCursor(rows)
  if (current) setLineCursor(switchSide(rows, current, side), true)
}

/** A click on a line focuses it, so the keys carry on from there. */
export function focusLine(path: string, spot: Spot): void {
  setLineCursor({ path, ...spot, anchor: spot.no }, false)
}

export const clearLineCursor = () => useReview.setState({ lineCursor: undefined })

/* ───────── Comments ───────── */

/** C: a comment on the focused line or range; with none, on the current change's first changed lines (or the file's first change). */
export function commentOnCursor(): void {
  const { cursor, selectedPath, files, tab } = useReview.getState()
  if (tab !== 'changes') showTab('changes')
  const focused = liveCursor(currentRows())
  if (focused) return openDraft({ path: focused.path, ...cursorRange(focused), text: '' })
  const path = cursor?.path ?? selectedPath
  const diff = path ? files[path]?.diff : undefined
  const hunk = diff?.hunks[Math.max(0, cursor && cursor.path === path ? cursor.hunk : 0)]
  const run = hunk && firstChangeRun(hunk.lines)
  if (path && run) openDraft({ path, ...run, text: '' })
}

/** Opens the comment box. One with words in it is never thrown away for another: it is brought back into view instead. */
export function openDraft(draft: Draft): void {
  const open = useReview.getState().draft
  if (open?.text.trim() && (open.path !== draft.path || open.startLine !== draft.startLine || open.endLine !== draft.endLine || open.side !== draft.side)) {
    useReview.setState({ selecting: undefined })
    requestAnimationFrame(() => {
      const box = document.querySelector<HTMLTextAreaElement>('.review-comment__input')
      box?.scrollIntoView({ block: 'nearest' })
      box?.focus()
    })
    return
  }
  useReview.setState({ draft, selecting: undefined })
}

export function cancelDraft(): void {
  useReview.setState({ draft: undefined, selecting: undefined })
}

function patchReview(taskId: ID, fn: (review: TaskReview) => TaskReview) {
  const task = taskOf(taskId)
  if (!task) return
  state().updateTask(taskId, { review: fn(task.review ?? { comments: [], counter: 0 }) })
}

/** A new comment from the open draft, numbered on from the task's last one. */
function commentFrom(draft: Draft, text: string, review: TaskReview, extra: Partial<ReviewComment> = {}): ReviewComment {
  const diff = useReview.getState().files[draft.path]?.diff
  return {
    id: newId(),
    ref: review.counter + 1,
    path: draft.path,
    side: draft.side,
    startLine: draft.startLine,
    endLine: draft.endLine,
    anchor: diff ? anchorText(sideLines(diff, draft.side), draft.startLine, draft.endLine) : [],
    text,
    state: 'pending',
    createdAt: now(),
    ...extra,
  }
}

/** The task's own pull request while it's open: a change asked for in review is pushed to it (nothing is posted to GitHub). */
function openPrOf(task: Task) {
  const pr = task.pr
  return pr && pr.state === 'OPEN' && isOwnPr(pr, task.workspace.worktree) ? { number: pr.number, url: pr.url } : undefined
}

/**
 * Sends the draft to the agent now, with the lines quoted, instead of keeping
 * it for a batch. It stays under the lines as a thread: the agent's reply (an
 * answer, or what it changed) shows beneath it as it comes.
 */
export function sendDraft(): void {
  const { draft, taskId, material } = useReview.getState()
  if (!draft || !taskId || draft.commentId) return
  const text = draft.text.trim()
  if (!text) return
  const task = taskOf(taskId)
  if (!task) return
  const asked = commentFrom(draft, text, task.review ?? { comments: [], counter: 0 }, { state: 'sent', sentAt: now(), asked: true, ...(material && { material }) })
  patchReview(taskId, (review) => ({ ...review, counter: asked.ref, comments: [...review.comments, asked] }))
  cancelDraft()
  void talkInReview(taskId, askPrompt(asked, { pr: openPrOf(task), materials: task.review?.materials }))
}

/** Saves the open draft as a comment for the next batch (or the edit of one). Empty text discards it. */
export function saveDraft(): void {
  const { draft, taskId, material } = useReview.getState()
  if (!draft || !taskId) return
  const text = draft.text.trim()
  if (!text) return cancelDraft()
  patchReview(taskId, (review) => {
    if (draft.commentId) return { ...review, comments: review.comments.map((c) => (c.id === draft.commentId ? { ...c, text } : c)) }
    const comment = commentFrom(draft, text, review, material ? { material } : {})
    return { ...review, counter: comment.ref, comments: [...review.comments, comment] }
  })
  cancelDraft()
}

/** A follow-up on a thread: a new draft on the same lines, sent on its own like the first. */
export function replyToComment(comment: ReviewComment): void {
  openDraft({ path: comment.path, side: comment.side, startLine: comment.startLine, endLine: comment.endLine, text: '' })
}

export function editComment(comment: ReviewComment): void {
  openDraft({ path: comment.path, side: comment.side, startLine: comment.startLine, endLine: comment.endLine, text: comment.text, commentId: comment.id })
}

export function deleteComment(taskId: ID, commentId: ID): void {
  patchReview(taskId, (review) => ({ ...review, comments: review.comments.filter((c) => c.id !== commentId) }))
}

export function setCommentState(taskId: ID, commentId: ID, next: ReviewComment['state']): void {
  patchReview(taskId, (review) => ({ ...review, comments: review.comments.map((c) => (c.id === commentId ? { ...c, state: next } : c)) }))
}

export const pendingComments = (task: Pick<Task, 'review'> | undefined) => task?.review?.comments.filter((c) => c.state === 'pending') ?? []

/**
 * Every unsent comment goes to the agent as one message in the review
 * conversation, each with its file, lines and code (and, once the task has an
 * open pull request, a word to push the fixes to it); it makes the changes
 * while the card stays in Review. Returns false when there was nothing to send.
 */
export function sendComments(taskId: ID): boolean {
  if (useReview.getState().draft?.text.trim()) saveDraft()
  const task = taskOf(taskId)
  const batch = pendingComments(task)
  if (!task || !batch.length) return false
  // Written before they're marked sent: a reopened comment quotes the agent's last answer.
  const prompt = reviewPrompt(batch, { answers: commentReplies(batch, task.thread), pr: openPrOf(task), materials: task.review?.materials })
  const sentAt = now()
  const ids = new Set(batch.map((c) => c.id))
  patchReview(taskId, (review) => ({
    ...review,
    comments: review.comments.map((c) => (ids.has(c.id) ? { ...c, state: 'sent' as const, sentAt } : c)),
  }))
  void talkInReview(taskId, prompt)
  return true
}

/** A: the work is accepted; the project's approval step runs, the card moves to Done and the review closes. A failed step keeps it open. */
export async function approveReview(taskId: ID): Promise<void> {
  const unsent = pendingComments(taskOf(taskId)).length
  const result = await approveTask(taskId)
  if (!result.ok) return
  closeReview()
  if (unsent) toast({ title: 'Approved', body: `${unsent} unsent ${unsent === 1 ? 'comment stays' : 'comments stay'} on the task.` })
}

/** What asking for annotations says in the conversation; the agent knows to answer it with scop_annotate_diff. */
export const EXPLAIN_PROMPT = 'Walk me through this diff: annotate it with a one-line summary of each file and notes on the parts that are hard to follow, risky or worth checking.'

/** Has the agent annotate the diff, from the review: the notes appear between the lines as it writes them. */
export function explainDiff(taskId: ID): void {
  useReview.setState({ notes: true })
  void talkInReview(taskId, EXPLAIN_PROMPT)
}

export const toggleNotes = () => useReview.setState((s) => ({ notes: !s.notes }))

export const toggleLayout = () => useReview.setState((s) => ({ layout: s.layout === 'unified' ? 'split' : 'unified' }))

/* ───────── Viewed ───────── */

/**
 * Marks files viewed (folding them) or unviewed (opening them). Marking one
 * file pins its folded header to the top, so the next file starts right under
 * it instead of the reader landing somewhere in its middle.
 */
export function setViewed(paths: string[], on: boolean): void {
  const { changes, viewed, folded, taskId } = useReview.getState()
  if (!changes || !taskId) return
  const nextViewed = { ...viewed }
  const nextFolded = { ...folded }
  for (const path of paths) {
    const file = changes.files.find((f) => f.path === path)
    if (!file) continue
    if (on) nextViewed[path] = file.signature
    else delete nextViewed[path]
    nextFolded[path] = on
  }
  useReview.setState({ viewed: nextViewed, folded: nextFolded })
  saveViewed(taskId, nextViewed)
  if (on && paths.length === 1) {
    const next = changes.files.slice(changes.files.findIndex((f) => f.path === paths[0]) + 1).find((f) => viewedState(f, nextViewed) !== 'viewed')
    if (next) {
      scrollSpy.holdUntil = performance.now() + 250
      useReview.setState({ selectedPath: next.path, cursor: { path: next.path, hunk: -1 } })
    }
    requestAnimationFrame(() => document.querySelector(`[data-file="${CSS.escape(paths[0])}"]`)?.scrollIntoView({ block: 'start', behavior: 'instant' }))
  }
}

/** v: toggles viewed on the file you're on. */
export function toggleViewedSelected(): void {
  const { changes, selectedPath, viewed } = useReview.getState()
  const file = changes?.files.find((f) => f.path === selectedPath)
  if (file) setViewed([file.path], viewedState(file, viewed) !== 'viewed')
}

/** From the comment list: open its file if folded and bring the comment to the middle of the screen. */
export function revealComment(comment: Pick<ReviewComment, 'id' | 'path'>): void {
  useReview.setState((s) => ({ folded: { ...s.folded, [comment.path]: false }, selectedPath: comment.path, lastComment: comment.id }))
  requestAnimationFrame(() => {
    const card = document.querySelector(`[data-comment="${CSS.escape(comment.id)}"]`)
    scrollToElement(card, 'center')
    card?.animate([{ boxShadow: '0 0 0 2px var(--border-focus)' }, { boxShadow: '0 0 0 2px transparent' }], { duration: 900, easing: 'ease-out' })
  })
}

/**
 * ] and [: the next or previous open comment, in reading order, from the one
 * last revealed (or the top). Wraps around, so ] keeps cycling through them.
 */
export function stepComment(delta: 1 | -1): void {
  const task = openReviewTask()
  const { changes, lastComment } = useReview.getState()
  const open = openInOrder(task?.review?.comments ?? [], changes?.files.map((f) => f.path) ?? [])
  if (!open.length) return
  const at = open.findIndex((c) => c.id === lastComment)
  const next = open[at === -1 ? (delta === 1 ? 0 : open.length - 1) : (at + delta + open.length) % open.length]
  useReview.setState({ tab: 'changes' })
  revealComment(next)
}

export const showTab = (tab: 'overview' | 'changes') => useReview.setState({ tab })

/**
 * From the Overview: the Changes tab at a file, or at a line of it when the
 * line is in the diff (the new side, as the agent counts lines).
 */
export function revealLine(path: string, line?: number): void {
  const { changes } = useReview.getState()
  if (!changes?.files.some((f) => f.path === path)) return
  scrollSpy.holdUntil = performance.now() + 600
  useReview.setState((s) => ({ tab: 'changes', folded: { ...s.folded, [path]: false }, selectedPath: path, cursor: { path, hunk: -1 } }))
  // Two frames: the tab mounts, then its diffs lay out.
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const scope = `[data-path="${CSS.escape(path)}"]`
      const row = line === undefined ? null : document.querySelector<HTMLElement>(`.diff-row${scope}[data-line="${line}"]:not(.diff-row--del), .diff-cell--right${scope}[data-line="${line}"]`)
      if (row) {
        row.scrollIntoView({ block: 'center' })
        row.animate([{ boxShadow: 'inset 0 0 0 100vmax var(--diff-flash), inset 2px 0 0 var(--fg-primary)' }, { boxShadow: 'inset 0 0 0 100vmax transparent, inset 2px 0 0 transparent' }], { duration: 1200, easing: 'ease-out' })
      } else document.querySelector(`[data-file="${CSS.escape(path)}"]`)?.scrollIntoView({ block: 'start' })
    }),
  )
}

export const toggleFold = (path: string) => useReview.setState((s) => ({ folded: { ...s.folded, [path]: !s.folded[path] } }))

/** Fresh target for the open review's task (it changes when a worktree is created). */
export function openTarget() {
  const task = openReviewTask()
  const project = task && state().projects.find((p) => p.id === task.projectId)
  return task && project ? diffTargetOf(task, project) : undefined
}

/** The conversation's id among the side panes (ds/useNarrow): a review too narrow for it beside the work opens it over the work. */
export const REVIEW_CHAT_PANE = 'review-chat'

/** Whether the conversation shows: beside the review, or over it while the review is too narrow. */
export function isChatShowing(): boolean {
  return isPaneNarrow(REVIEW_CHAT_PANE) ? isPeeking(REVIEW_CHAT_PANE) : useReview.getState().chat
}

/** Brings the conversation up where the user can see it, after a comment goes to the agent. */
export function showChat() {
  if (isPaneNarrow(REVIEW_CHAT_PANE)) peekPane(REVIEW_CHAT_PANE)
  else useReview.setState({ chat: true })
}

/** t and the header's button: shows or hides the conversation; opening it puts you in its box. */
export function toggleChat() {
  const open = !isChatShowing()
  togglePane(REVIEW_CHAT_PANE, () => useReview.setState({ chat: open }))
  if (open) requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('.review-chat textarea')?.focus())
}

/** The changed files' id among the side panes: a review too narrow for them beside the diff keeps them behind a button (f). */
export const REVIEW_FILES_PANE = 'review-files'

export function toggleFiles() {
  togglePane(REVIEW_FILES_PANE, () => {})
}

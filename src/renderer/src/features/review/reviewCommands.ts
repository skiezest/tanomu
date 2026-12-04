import { isPaneNarrow, isTypingTarget } from '@/ds'
import { focusedTask } from '@/features/board/reviewTarget'
import { useScop } from '@/state/store'
import {
  approveReview,
  canReview,
  cancelDraft,
  clearLineCursor,
  closeReview,
  commentOnCursor,
  moveLine,
  moveLineSide,
  openReview,
  openReviewTask,
  sendComments,
  sendDraft,
  stepFile,
  stepComment,
  stepHunk,
  toggleLayout,
  toggleNotes,
  explainDiff,
  toggleViewedSelected,
  showTab,
  toggleChat,
  toggleFiles,
  REVIEW_FILES_PANE,
} from './reviewActions'
import { useReview } from './reviewStore'

/**
 * The Review screen's keyboard, as app commands so they're listed in the
 * palette and the shortcuts sheet and can be rebound. They come before the
 * other commands (see commands.ts), so on the Review screen j, n, c, ], a, r,
 * the arrows and ⌘↵ mean what they mean here.
 */

export const REVIEW_OPEN_BINDING = 'd'

interface ReviewCommand {
  id: string
  title: string
  group: 'Review'
  binding?: string
  when?: () => boolean
  notWhileTyping?: boolean
  run: () => void
}

const inReview = () => useScop.getState().view.kind === 'review' && !document.querySelector('[role="dialog"]')

/** On the Changes tab, where there are lines to focus. */
const onChanges = () => inReview() && useReview.getState().tab === 'changes' && !!useReview.getState().changes?.files.length

/** Side by side with a focused line, where ←/→ cross to the other cell. */
const sideBySide = () => onChanges() && useReview.getState().layout === 'split' && !!useReview.getState().lineCursor

/** Typing somewhere else (the Delegate's box): leave its keys alone. */
const typingElsewhere = () => {
  const active = document.activeElement
  return isTypingTarget(active) && !active?.closest('.review')
}

const hasOpenComments = () => inReview() && !!openReviewTask()?.review?.comments.some((c) => c.state !== 'resolved')

const withTask = (fn: (taskId: string) => void) => () => {
  const task = openReviewTask()
  if (task) fn(task.id)
}

/** The task "d" opens: the open task page, else the focused card. */
const reviewable = () => {
  const view = useScop.getState().view
  if (view.kind !== 'task' && view.kind !== 'board') return undefined
  const found = focusedTask()
  return found && canReview(found.task) ? found.task : undefined
}

export const reviewCommands: ReviewCommand[] = [
  {
    id: 'review.open',
    title: 'Review the result',
    group: 'Review',
    binding: REVIEW_OPEN_BINDING,
    when: () => !!reviewable(),
    run: () => {
      const task = reviewable()
      if (task) openReview(task.id)
    },
  },
  {
    id: 'review.close',
    title: 'Close review',
    group: 'Review',
    binding: 'escape',
    when: () => inReview() && !typingElsewhere(),
    run: () => {
      const { draft, lineCursor } = useReview.getState()
      if (draft) cancelDraft()
      else if (isTypingTarget(document.activeElement)) (document.activeElement as HTMLElement).blur()
      else if (lineCursor) clearLineCursor()
      else closeReview()
    },
  },
  { id: 'review.nextFile', title: 'Next file', group: 'Review', binding: 'j', when: inReview, run: () => stepFile(1) },
  { id: 'review.prevFile', title: 'Previous file', group: 'Review', binding: 'k', when: inReview, run: () => stepFile(-1) },
  { id: 'review.nextHunk', title: 'Next change', group: 'Review', binding: 'n', when: inReview, run: () => stepHunk(1) },
  { id: 'review.prevHunk', title: 'Previous change', group: 'Review', binding: 'p', when: inReview, run: () => stepHunk(-1) },
  // The focused line: ↑/↓ move it, ⇧ grows it into a range, c comments on it (or on the current change when no line is focused).
  { id: 'review.lineDown', title: 'Focus the next line', group: 'Review', binding: 'down', when: onChanges, run: () => moveLine(1) },
  { id: 'review.lineUp', title: 'Focus the previous line', group: 'Review', binding: 'up', when: onChanges, run: () => moveLine(-1) },
  { id: 'review.rangeDown', title: 'Extend the lines down', group: 'Review', binding: 'shift+down', notWhileTyping: true, when: onChanges, run: () => moveLine(1, true) },
  { id: 'review.rangeUp', title: 'Extend the lines up', group: 'Review', binding: 'shift+up', notWhileTyping: true, when: onChanges, run: () => moveLine(-1, true) },
  { id: 'review.lineOld', title: 'Focus the old side', group: 'Review', binding: 'left', when: sideBySide, run: () => moveLineSide('old') },
  { id: 'review.lineNew', title: 'Focus the new side', group: 'Review', binding: 'right', when: sideBySide, run: () => moveLineSide('new') },
  { id: 'review.comment', title: 'Comment on the focused line', group: 'Review', binding: 'c', when: () => inReview() && !!useReview.getState().changes?.files.length, run: commentOnCursor },
  { id: 'review.nextComment', title: 'Next comment', group: 'Review', binding: ']', when: hasOpenComments, run: () => stepComment(1) },
  { id: 'review.prevComment', title: 'Previous comment', group: 'Review', binding: '[', when: hasOpenComments, run: () => stepComment(-1) },
  {
    id: 'review.send',
    title: 'Send to the agent',
    group: 'Review',
    binding: 'mod+enter',
    when: () => inReview() && !typingElsewhere(),
    run: withTask((taskId) => {
      // In the comment box ⌘↵ sends it; anywhere else it sends the comments kept for later.
      if (useReview.getState().draft) sendDraft()
      else sendComments(taskId)
    }),
  },
  { id: 'review.approve', title: 'Approve the change', group: 'Review', binding: 'a', when: inReview, run: withTask(approveReview) },
  { id: 'review.overview', title: 'Show the overview', group: 'Review', binding: '1', when: inReview, run: () => showTab('overview') },
  { id: 'review.changes', title: 'Show the changes', group: 'Review', binding: '2', when: () => inReview() && !!useReview.getState().changes?.files.length, run: () => showTab('changes') },
  { id: 'review.viewed', title: 'Mark file viewed', group: 'Review', binding: 'v', when: inReview, run: toggleViewedSelected },
  { id: 'review.notes', title: 'Show or hide the agent’s notes on the diff', group: 'Review', binding: 'e', when: inReview, run: toggleNotes },
  { id: 'review.explain', title: 'Ask the agent to explain the diff', group: 'Review', binding: 'shift+e', when: inReview, run: withTask(explainDiff) },
  { id: 'review.chat', title: 'Show or hide the conversation', group: 'Review', binding: 't', when: inReview, run: toggleChat },
  {
    id: 'review.files',
    title: 'Show or hide the changed files',
    group: 'Review',
    binding: 'f',
    // Beside a roomy diff the files always show; a narrow review keeps them behind this.
    when: () => inReview() && useReview.getState().tab === 'changes' && isPaneNarrow(REVIEW_FILES_PANE),
    run: toggleFiles,
  },
  { id: 'review.layout', title: 'Switch unified / split diff', group: 'Review', binding: 's', when: inReview, run: toggleLayout },
]

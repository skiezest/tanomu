import { useEffect, useRef } from 'react'
import { Check, CornerDownRight, Pencil, RotateCcw, Trash2 } from '@/ds/icons'
import type { ID, ReviewComment } from '@shared/types'
import { Avatar, Button, IconButton, chordFromEvent, cx, formatShortcut } from '@/ds'
import { useTask } from '@/state/store'
import { AgentActivity } from '@/features/board/AgentPulse'
import { Markdown } from '@/features/board/Markdown'
import { isAgentBusy } from '@/features/board/taskMeta'
import { commentRef } from './comments'
import { cancelDraft, deleteComment, editComment, replyToComment, saveDraft, sendDraft, setCommentState } from './reviewActions'
import { useReview } from './reviewStore'

const STATE_LABEL: Record<ReviewComment['state'], string> = {
  pending: 'Not sent',
  sent: 'With the agent',
  addressed: 'Addressed?',
  resolved: 'Resolved',
}

const range = (start: number, end: number) => (start === end ? `line ${start}` : `lines ${start}–${end}`)

interface CommentCardProps {
  taskId: ID
  comment: ReviewComment
  /** The agent's answer, read from its messages. */
  reply?: string
  /** Its lines are gone from the diff: shown with the code it was written on. */
  outdated?: boolean
}

/** A saved comment, inline under its lines: its state, the agent's answer, and what you can do next. */
export function CommentCard({ taskId, comment, reply, outdated }: CommentCardProps) {
  if (comment.asked) return <AskedThread taskId={taskId} comment={comment} reply={reply} outdated={outdated} />
  const resolved = comment.state === 'resolved'
  return (
    <div className={cx('review-comment', `review-comment--${comment.state}`, outdated && 'review-comment--outdated')} data-comment={comment.id}>
      <div className="review-comment__head">
        <span className="review-comment__ref">{commentRef(comment)}</span>
        <span className="review-comment__state">{outdated && comment.state === 'pending' ? 'Outdated' : STATE_LABEL[comment.state]}</span>
        {outdated && <span className="review-comment__where">was on {range(comment.startLine, comment.endLine)}</span>}
        <span className="review-comment__actions">
          {comment.state === 'pending' && (
            <>
              <IconButton size="sm" icon={<Pencil />} label="Edit comment" onClick={() => editComment(comment)} />
              <IconButton size="sm" icon={<Trash2 />} label="Delete comment" onClick={() => deleteComment(taskId, comment.id)} />
            </>
          )}
          {(comment.state === 'addressed' || comment.state === 'sent') && (
            <>
              <Button size="sm" variant="ghost" icon={<RotateCcw />} onClick={() => setCommentState(taskId, comment.id, 'pending')} title="Not right yet: send it again with your next batch">
                Reopen
              </Button>
              <Button size="sm" variant={comment.state === 'addressed' ? 'secondary' : 'ghost'} icon={<Check />} onClick={() => setCommentState(taskId, comment.id, 'resolved')}>
                Resolve
              </Button>
            </>
          )}
          {resolved && (
            <Button size="sm" variant="ghost" icon={<RotateCcw />} onClick={() => setCommentState(taskId, comment.id, 'pending')}>
              Reopen
            </Button>
          )}
        </span>
      </div>
      {outdated && comment.anchor.length > 0 && <pre className="review-comment__quote">{comment.anchor.join('\n')}</pre>}
      <div className="review-comment__text">{comment.text}</div>
      {reply && !resolved && (
        <div className="review-comment__reply">
          <CornerDownRight size={12} className="review-comment__reply-icon" />
          {/* Agents name files and symbols in `code`: set them as code, not backticks. */}
          <Markdown text={reply} inline />
        </div>
      )}
    </div>
  )
}

/**
 * A question (or a change) sent from the lines on its own: a small thread under
 * them, your words then the agent's answer, the way a pull request reads. While
 * the agent works on it the answer's place says what it is doing. Resolved, it
 * folds to one line.
 */
function AskedThread({ taskId, comment, reply, outdated }: Required<Pick<CommentCardProps, 'taskId' | 'comment'>> & Pick<CommentCardProps, 'reply' | 'outdated'>) {
  const task = useTask(taskId)
  const resolved = comment.state === 'resolved'
  const waiting = !reply && !!task && isAgentBusy(task)
  if (resolved) {
    return (
      <div className="review-comment review-comment--resolved review-ask review-ask--folded" data-comment={comment.id}>
        <div className="review-comment__head">
          <Check size={12} className="review-ask__done" />
          <span className="review-ask__summary">{comment.text}</span>
          <span className="review-comment__actions">
            <Button size="sm" variant="ghost" icon={<RotateCcw />} onClick={() => setCommentState(taskId, comment.id, 'sent')}>
              Reopen
            </Button>
          </span>
        </div>
      </div>
    )
  }
  return (
    <div className={cx('review-comment', 'review-ask', `review-comment--${comment.state}`, outdated && 'review-comment--outdated')} data-comment={comment.id}>
      {outdated && (
        <>
          <span className="review-comment__where">Was on {range(comment.startLine, comment.endLine)}</span>
          {comment.anchor.length > 0 && <pre className="review-comment__quote">{comment.anchor.join('\n')}</pre>}
        </>
      )}
      <div className="review-ask__turn">
        <Avatar name="You" size={18} />
        <div className="review-ask__body">
          <div className="review-comment__text">{comment.text}</div>
        </div>
      </div>
      <div className="review-ask__turn review-ask__turn--agent">
        <Avatar name="Agent" kind="agent" size={18} />
        <div className="review-ask__body">
          {reply ? (
            <Markdown text={reply} className="review-ask__answer" />
          ) : waiting ? (
            <AgentActivity activity={task?.agent.activity || 'Thinking'} className="review-ask__waiting" />
          ) : (
            <span className="review-ask__pending">{STATE_LABEL[comment.state]}</span>
          )}
        </div>
      </div>
      <div className="review-ask__foot">
        {comment.state === 'addressed' && <span className="review-ask__note">The agent changed these lines</span>}
        <span className="review-comment__actions">
          <Button size="sm" variant="ghost" icon={<CornerDownRight />} onClick={() => replyToComment(comment)}>
            Reply
          </Button>
          <Button size="sm" variant={comment.state === 'addressed' ? 'secondary' : 'ghost'} icon={<Check />} onClick={() => setCommentState(taskId, comment.id, 'resolved')}>
            Resolve
          </Button>
        </span>
      </div>
    </div>
  )
}

/** The comment being written, under the lines it is about. ⌘↵ saves, Esc cancels. */
export function CommentDraft() {
  const draft = useReview((s) => s.draft)
  const input = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    const element = input.current
    if (!element) return
    element.focus()
    element.setSelectionRange(element.value.length, element.value.length)
  }, [draft?.path, draft?.startLine, draft?.endLine, draft?.commentId])

  if (!draft) return null
  return (
    <div className="review-comment review-comment--draft">
      <textarea
        ref={input}
        className="review-comment__input"
        rows={2}
        value={draft.text}
        placeholder={`${draft.commentId ? 'Comment on' : 'Ask about, or change,'} ${range(draft.startLine, draft.endLine)}${draft.side === 'old' ? ' (removed)' : ''}…`}
        onChange={(event) => useReview.setState({ draft: { ...draft, text: event.target.value } })}
        onKeyDown={(event) => {
          const chord = chordFromEvent(event.nativeEvent)
          if (chord === 'mod+enter') {
            event.preventDefault()
            if (draft.commentId) saveDraft()
            else sendDraft()
          } else if (chord === 'mod+shift+enter') {
            // Claimed even when editing a saved comment, so it never falls through to Send queued message now.
            event.preventDefault()
            if (!draft.commentId) saveDraft()
          } else if (chord === 'escape') {
            event.preventDefault()
            cancelDraft()
          }
        }}
      />
      <div className="review-comment__foot">
        <span className="review-comment__hint">{draft.commentId ? 'Sent to the agent with your other comments' : 'Ask, or ask for a change'}</span>
        <Button size="sm" variant="ghost" onClick={cancelDraft} shortcut="Esc">
          Cancel
        </Button>
        {!draft.commentId && (
          <Button size="sm" variant="secondary" onClick={saveDraft} disabled={!draft.text.trim()} shortcut={formatShortcut('mod+shift+enter').join('')}>
            Later
          </Button>
        )}
        <Button size="sm" variant="primary" onClick={draft.commentId ? saveDraft : sendDraft} disabled={!draft.text.trim()} shortcut={formatShortcut('mod+enter').join('')}>
          {draft.commentId ? 'Save' : 'Send'}
        </Button>
      </div>
    </div>
  )
}

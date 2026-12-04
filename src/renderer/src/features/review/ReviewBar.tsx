import { useState } from 'react'
import { ArrowUp, Check } from '@/ds/icons'
import type { Project, Task } from '@shared/types'
import { planApproval } from '@shared/approval'
import { Button, cx, formatShortcut } from '@/ds'
import { useApproving } from '@/features/board/agentActions'
import { isAgentBusy } from '@/features/board/taskMeta'
import { verdictConsequences } from './brief'
import { approveReview, pendingComments, sendComments } from './reviewActions'

/**
 * The verdict, always in reach under the review: Approve, and the comments
 * kept for later when there are any. Talking the change through happens in the
 * conversation; the line on the left says what is going on, and pointing at a
 * button spells out what it does.
 */
export function ReviewBar({ task, project, changed }: { task: Task; project: Project; changed?: boolean }) {
  const [preview, setPreview] = useState<'approve' | 'send'>()
  const pending = pendingComments(task)
  const busy = isAgentBusy(task)
  const result = verdictConsequences({ task, project, pending, changed })
  const plan = planApproval(task, project, { changed })
  const approving = useApproving((s) => s.ids.includes(task.id))
  const lines = preview === 'approve' ? result.approve : preview === 'send' ? result.send : undefined
  const status = approving
    ? `${plan.effects[0].replace(/\.$/, '')}…`
    : busy
    ? 'The agent is working on it; what it does shows up here as it goes.'
    : pending.length
      ? `${pending.length} ${pending.length === 1 ? 'comment' : 'comments'} in the batch, not sent yet.`
      : plan.effects[0]

  const hover = (which: typeof preview) => ({
    onPointerEnter: () => setPreview(which),
    onPointerLeave: () => setPreview(undefined),
    onFocus: () => setPreview(which),
    onBlur: () => setPreview(undefined),
  })

  return (
    <div className="review-bar">
      {lines && (
        <div className="review-bar__preview" role="status">
          {lines.map((line, i) => (
            <span key={i} className={cx('review-bar__effect', i === 0 && 'review-bar__effect--lead')}>
              {line}
            </span>
          ))}
        </div>
      )}
      <span className="review-bar__status">{status}</span>
      {pending.length > 0 && (
        <span {...hover('send')}>
          <Button size="md" variant="secondary" icon={<ArrowUp />} shortcut={formatShortcut('mod+enter').join('')} onClick={() => sendComments(task.id)}>
            {`Send ${pending.length} ${pending.length === 1 ? 'comment' : 'comments'}`}
          </Button>
        </span>
      )}
      <span {...hover('approve')}>
        <Button size="md" variant="primary" icon={<Check />} shortcut="A" disabled={approving} onClick={() => void approveReview(task.id)}>
          {plan.label}
        </Button>
      </span>
    </div>
  )
}

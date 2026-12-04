import { Check, CornerDownRight, GitPullRequest, SkipForward, Wrench } from '@/ds/icons'
import { prCommentLocation, type PrCommentState } from '@shared/pull-requests'
import type { ID } from '@shared/types'
import { Avatar, Badge, Button, cx } from '@/ds'
import { useScop } from '@/state/store'
import { ActivityRow, Name } from './ThreadEntries'
import { Markdown } from './Markdown'
import { Time } from './ThreadParts'
import { nextProposal } from './proposals'
import { decidePrComment, nextPrQuestion, type PrCommentEntry } from './prReview'
import './PrComment.css'

const stateBadge: Record<PrCommentState, { label: string; color: 'gray' | 'yellow' | 'orange' | 'green' | 'mono' } | undefined> = {
  pending: { label: 'New', color: 'gray' },
  asking: { label: 'Needs you', color: 'orange' },
  approved: { label: 'Will fix', color: 'yellow' },
  skipped: undefined,
  sent: { label: 'Agent is on it', color: 'yellow' },
  replied: { label: 'Answered', color: 'mono' },
  resolved: { label: 'Resolved', color: 'green' },
}

/**
 * A reviewer's comment on the task's pull request: who, where, what they said,
 * and where it stands. In "ask" mode it carries Fix (Y) and Skip (N); a skipped
 * comment folds to one row.
 */
export function PrCommentView({ entry, taskId }: { entry: PrCommentEntry; taskId: ID }) {
  const keyed = useScop((s) => {
    const task = s.tasks.find((t) => t.id === taskId)
    return !nextProposal(task) && nextPrQuestion(task)?.id === entry.id
  })
  const agentName = useScop((s) => (s.settings.provider === 'codex' ? 'Codex' : 'Claude'))
  const where = prCommentLocation(entry)

  if (entry.state === 'skipped') {
    return (
      <ActivityRow icon={<SkipForward size={12} />} at={entry.createdAt}>
        Skipped <Name>@{entry.author}</Name>’s comment on{' '}
        <a className="pr-comment__where" href={entry.url} target="_blank" rel="noreferrer">
          {where}
        </a>
      </ActivityRow>
    )
  }

  const badge = stateBadge[entry.state]
  return (
    <article className={cx('pr-comment', entry.state === 'asking' && 'pr-comment--asking')} data-state={entry.state} aria-label={`Review comment R${entry.ref} by ${entry.author}`}>
      <header className="pr-comment__head">
        <Avatar name={entry.author} kind="user" size={20} />
        <span className="pr-comment__who">
          <span className="pr-comment__author">@{entry.author}</span>
          <span className="pr-comment__on">on</span>
          <a className={cx('pr-comment__where', !entry.path && 'pr-comment__where--plain')} href={entry.url} target="_blank" rel="noreferrer" title="Open on GitHub">
            {where}
          </a>
        </span>
        <span className="pr-comment__ref" title={`Pull request #${entry.prNumber}`}>
          <GitPullRequest size={11} />R{entry.ref}
        </span>
        <Time iso={entry.createdAt} />
        {badge && (
          <Badge variant="solid" size="sm" color={badge.color}>
            {badge.label}
          </Badge>
        )}
      </header>
      <Markdown text={entry.body} className="pr-comment__body" />
      {entry.reply && (
        <div className="pr-comment__reply">
          {entry.state === 'resolved' ? <Check size={12} /> : <CornerDownRight size={12} />}
          <span>
            <Name>{agentName}</Name> {entry.state !== 'resolved' ? 'replied' : entry.source === 'thread' ? 'fixed it and resolved the thread' : 'fixed it and replied'}: {entry.reply}
          </span>
        </div>
      )}
      {(entry.state === 'asking' || entry.state === 'pending') && (
        <footer className="pr-comment__actions">
          <Button size="sm" variant="primary" icon={<Wrench />} shortcut={keyed ? 'Y' : undefined} onClick={() => decidePrComment(taskId, entry.id, 'fix')}>
            Fix
          </Button>
          <Button size="sm" variant="ghost" shortcut={keyed ? 'N' : undefined} onClick={() => decidePrComment(taskId, entry.id, 'skip')}>
            Skip
          </Button>
          <span className="pr-comment__hint">Fix sends it to the agent to change, push and resolve on GitHub.</span>
        </footer>
      )}
    </article>
  )
}

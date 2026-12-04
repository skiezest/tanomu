import { memo, useMemo } from 'react'
import { Sparkles } from '@/ds/icons'
import type { Project, Task } from '@shared/types'
import { AgentActivity } from '@/features/board/AgentPulse'
import { isAgentBusy } from '@/features/board/taskMeta'
import { timeAgo, useNow } from '@/features/board/time'
import { BriefBlocks } from './BriefBlocks'
import { fallbackBrief } from './brief'
import { agentReports, evidenceOf } from './evidence'
import { useReview } from './reviewStore'
import { riskFlags } from './risks'
import { ReviewSections } from './slots'
import { useOtherWork } from './useOtherWork'

/**
 * The Review screen's first tab: a page about the change, the agent's brief or
 * one Scop builds from the diff and the thread. The verdict is the bar below;
 * the diff is one key away (2).
 */
export const ReviewOverview = memo(function ReviewOverview({ task, project, hasDiff }: { task: Task; project: Project; hasDiff: boolean }) {
  const read = useReview((s) => s.changes)
  // An empty diff is no diff: the overview reads like any other task's result.
  const changes = read?.files.length ? read : undefined
  const evidence = useMemo(() => evidenceOf({ thread: task.thread }), [task.thread])
  const others = useOtherWork(task, project)
  const flags = useMemo(() => (changes ? riskFlags(changes.files, others) : []), [changes, others])
  const openComments = task.review?.comments.filter((c) => c.state !== 'resolved').length ?? 0
  const brief = useMemo(() => {
    if (task.review?.brief) return task.review.brief
    // With a diff, wait for it; without one (a research task) the thread is all there is.
    if (hasDiff && !changes) return undefined
    const updates = agentReports(task.thread).map((e) => e.text)
    return fallbackBrief({ task, changes, evidence, flags, openComments, updates })
  }, [task, changes, evidence, flags, openComments, hasDiff])
  const paths = useMemo(() => new Set(changes?.files.map((f) => f.path) ?? []), [changes])
  const now = useNow()
  const busy = isAgentBusy(task)

  if (!brief) return <div className="review-overview review-overview--loading" aria-busy />

  return (
    <div className="review-overview">
      <article className="brief">
        <header className="brief-head">
          {brief.by === 'agent' && (
            <span className="brief-head__by">
              <Sparkles size={12} />
              Written by the agent · {timeAgo(brief.createdAt, now)}
            </span>
          )}
          <h1 className="brief-head__title">{brief.headline}</h1>
          {busy ? <AgentActivity activity={task.agent.activity ?? 'Working on your comments'} className="brief-head__activity" /> : <p className="brief-head__summary">{brief.summary}</p>}
        </header>
        <BriefBlocks blocks={brief.blocks} paths={paths} />
        {/* Slot: agent-proposed mind-map note updates and other registered review sections (see slots.tsx). */}
        <ReviewSections task={task} project={project} />
      </article>
    </div>
  )
})

import { useEffect, useMemo, useState } from 'react'
import { ArrowUpRight as ExternalLink, BookOpen, Check, FileText, GitCompareArrows, Sparkles } from '@/ds/icons'
import { planApproval } from '@shared/approval'
import { linkLabel } from '@shared/results'
import type { ReviewMaterial } from '@shared/review-materials'
import type { ReviewTarget } from '@shared/review'
import type { Project, Task } from '@shared/types'
import { bridge } from '@/bridge'
import { Button, cx } from '@/ds'
import { approveTask, useApproving } from '@/features/board/agentActions'
import { openLightbox } from '@/features/board/Lightbox'
import { Markdown } from '@/features/board/Markdown'
import { isAgentBusy, statusById } from '@/features/board/taskMeta'
import { taskPrLink, withoutTaskPr } from '@/features/board/taskPr'
import { formatBytes, timeAgo, useNow } from '@/features/board/time'
import { VideoPlayer } from '@/features/video'
import { evidenceOf } from './evidence'
import { REVIEW_OPEN_BINDING } from './reviewCommands'
import { openReview } from './reviewActions'
import { diffMaterialsOf, diffTargetOf, materialTargetOf } from './session'
import './TaskResult.css'

/**
 * The task's end result, at the top of its own page once the agent hands it
 * over: its report, the recordings, screenshots and files it attached, links to
 * what it made elsewhere, and its diff when it changed code. Any kind of task
 * reads the same way; each part shows only when the task produced it. In Review
 * the verdict sits under it: Approve (its tooltip says what it does), or keep
 * iterating in the message box below (R).
 */
export function TaskResult({ task, project }: { task: Task; project: Project }) {
  const category = statusById(project, task.statusId)?.category
  const evidence = useMemo(() => evidenceOf({ thread: task.thread }), [task.thread])
  const changes = useChangeCount(task, diffTargetOf(task, project))
  const [expanded, setExpanded] = useState(false)
  const now = useNow()
  const inReview = category === 'review'
  const settled = category === 'done'
  const materials = task.review?.materials ?? []
  const diffs = diffMaterialsOf(task)
  const hasResult = !!evidence.report || evidence.outputs.length > 0 || !!changes || !!task.review?.brief || materials.length > 0
  if ((!inReview && !settled) || !hasResult) return null

  const media = evidence.outputs.filter((o) => o.media !== 'file')
  const files = evidence.outputs.filter((o) => o.media === 'file')
  const gallery = media.filter((o) => o.media === 'image').map((o) => ({ src: o.attachment.url, alt: o.attachment.name, caption: o.caption }))
  const report = evidence.report
  const long = !!report && report.length > 700
  // The task's own PR has its button in the header; a link to it in the report isn't repeated here.
  const links = withoutTaskPr(evidence.links, taskPrLink(task))

  return (
    <section className={cx('task-result', inReview && 'task-result--review')} aria-label="Result">
      <header className="task-result__head">
        <span className="task-result__eyebrow">
          <Sparkles size={12} />
          Result
        </span>
        {task.agent.finishedAt && <span className="task-result__when">{timeAgo(task.agent.finishedAt, now)}</span>}
      </header>

      {report && (
        <div className={cx('task-result__report', long && !expanded && 'task-result__report--clamped')}>
          <Markdown text={report} />
          {long && (
            <button type="button" className="task-result__more" onClick={() => setExpanded(!expanded)}>
              {expanded ? 'Show less' : 'Show all'}
            </button>
          )}
        </div>
      )}

      {media.length > 0 && (
        <div className="task-result__media">
          {media.map(({ attachment, caption, media: kind }) => (
            <figure key={attachment.id} className={cx('task-result__figure', kind === 'video' && 'task-result__figure--video')}>
              {kind === 'video' ? (
                <VideoPlayer src={attachment.url} name={attachment.name} className="task-result__video" />
              ) : (
                <button type="button" className="task-result__thumb" title={caption ?? attachment.name} onClick={() => openLightbox({ src: attachment.url, alt: attachment.name, caption }, gallery)}>
                  <img src={attachment.url} alt={caption ?? attachment.name} draggable={false} />
                </button>
              )}
              {caption && <figcaption className="task-result__caption">{caption}</figcaption>}
            </figure>
          ))}
        </div>
      )}

      {(files.length > 0 || links.length > 0 || !!changes || !!task.review?.brief || materials.length > 0) && (
        <div className="task-result__chips">
          {/* The brief and the diff open the same review: one chip for both, the diff when there is one. */}
          {task.review?.brief && !changes && (
            <button type="button" className="task-result__chip" onClick={() => openReview(task.id)} title={`Open the review (${REVIEW_OPEN_BINDING.toUpperCase()})`}>
              <BookOpen size={14} />
              <span>Review brief</span>
            </button>
          )}
          {changes && (
            <button type="button" className="task-result__chip" onClick={() => openReview(task.id)} title={`Open the review (${REVIEW_OPEN_BINDING.toUpperCase()})`}>
              <GitCompareArrows size={14} />
              <span>{diffs.length ? 'All changes' : changes.files === 1 ? '1 file changed' : `${changes.files} files changed`}</span>
              <DiffStat count={changes} />
            </button>
          )}
          {materials.map((material) => (
            <MaterialChip key={material.id} task={task} project={project} material={material} />
          ))}
          {files.map(({ attachment }) => (
            <a key={attachment.id} className="task-result__chip" href={attachment.url} target="_blank" rel="noreferrer" title={attachment.name}>
              <FileText size={14} />
              <span className="task-result__chip-name">{attachment.name}</span>
              <span className="task-result__chip-meta">{formatBytes(attachment.size)}</span>
            </a>
          ))}
          {links.map((url) => (
            <a key={url} className="task-result__chip" href={url} target="_blank" rel="noreferrer" title={url}>
              <ExternalLink size={14} />
              <span className="task-result__chip-name">{linkLabel(url)}</span>
            </a>
          ))}
        </div>
      )}

      {inReview && <Verdict task={task} project={project} changed={changes ? true : changes === null ? false : undefined} />}
    </section>
  )
}

function Verdict({ task, project, changed }: { task: Task; project: Project; changed?: boolean }) {
  const approving = useApproving((s) => s.ids.includes(task.id))
  const busy = isAgentBusy(task)
  const plan = planApproval(task, project, { changed })
  return (
    <div className="task-result__verdict">
      <Button variant="primary" icon={<Check />} shortcut="A" disabled={approving || busy} title={plan.effects.join(' ')} onClick={() => void approveTask(task.id)}>
        {approving ? 'Working…' : plan.label}
      </Button>
    </div>
  )
}

export interface ChangeCount {
  files: number
  additions: number
  deletions: number
}

export function DiffStat({ count }: { count: ChangeCount }) {
  return (
    <span className="task-result__diffstat">
      <span className="task-result__add">+{count.additions.toLocaleString('en-US')}</span> <span className="task-result__del">−{count.deletions.toLocaleString('en-US')}</span>
    </span>
  )
}

/** One review material the agent added: a diff opens in the review, a file or link opens on its own. */
function MaterialChip({ task, project, material }: { task: Task; project: Project; material: ReviewMaterial }) {
  const target = materialTargetOf(task, project, material)
  const count = useChangeCount(task, target)
  switch (material.kind) {
    case 'diff':
      return (
        <button type="button" className="task-result__chip" onClick={() => openReview(task.id, material.id)} title={material.note ?? `${material.base} → ${material.head}`}>
          <GitCompareArrows size={14} />
          <span className="task-result__chip-name">{material.title}</span>
          {count && <DiffStat count={count} />}
        </button>
      )
    case 'file':
      return (
        <a className="task-result__chip" href={material.attachment.url} target="_blank" rel="noreferrer" title={material.note ?? material.attachment.name}>
          <FileText size={14} />
          <span className="task-result__chip-name">{material.title}</span>
          <span className="task-result__chip-meta">{formatBytes(material.attachment.size)}</span>
        </a>
      )
    case 'link':
      return (
        <a className="task-result__chip" href={material.url} target="_blank" rel="noreferrer" title={material.note ?? material.url}>
          <ExternalLink size={14} />
          <span className="task-result__chip-name">{material.title}</span>
        </a>
      )
  }
}

/**
 * The size of a diff, read once the agent stops. Undefined while unknown or
 * when there is nothing to diff; null when it is empty, as for a rebase of
 * another PR or a research task.
 */
export function useChangeCount(task: Task, target: ReviewTarget | undefined): ChangeCount | null | undefined {
  const [count, setCount] = useState<ChangeCount | null>()
  const key = target ? `${target.path}:${target.base ?? ''}:${target.head ?? ''}` : ''
  const settledAt = task.agent.finishedAt
  useEffect(() => {
    if (!target) return setCount(undefined)
    let live = true
    bridge.review
      .changes(target)
      .then((changes) => {
        if (!live) return
        const files = changes.files
        setCount(files.length ? { files: files.length, additions: files.reduce((n, f) => n + f.additions, 0), deletions: files.reduce((n, f) => n + f.deletions, 0) } : null)
      })
      .catch(() => live && setCount(undefined))
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, settledAt])
  return count
}

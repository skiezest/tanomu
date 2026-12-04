import { useState } from 'react'
import { ArrowUpRight as ExternalLink, FileText, GitCompareArrows } from '@/ds/icons'
import { linkLabel } from '@shared/results'
import type { ReviewMaterial } from '@shared/review-materials'
import type { Project, Task } from '@shared/types'
import { Avatar, Kbd } from '@/ds'
import { statusById } from '@/features/board/taskMeta'
import { authorName } from '@/features/board/threadModel'
import { Time } from '@/features/board/ThreadParts'
import { formatBytes } from '@/features/board/time'
import { agentReports } from './evidence'
import { REVIEW_OPEN_BINDING } from './reviewCommands'
import { openReview } from './reviewActions'
import { diffTargetOf, materialTargetOf } from './session'
import { DiffStat, useChangeCount, type ChangeCount } from './TaskResult'
import './ReviewCard.css'

/** Sheets the illustration can stack behind the front one. */
const MAX_BACK_SHEETS = 2

/**
 * The review as it arrives in the activity: a message from the agent carrying
 * a card that opens the review, with a row for each material it put in front
 * of you. It reads the task as it is now, so a brief rewritten or a material
 * added during the review shows here too.
 */
export function ReviewCard({ task, project, at }: { task: Task; project: Project; at: string }) {
  const agent = agentReports(task.thread).at(-1)?.agent
  const name = authorName(agent)
  const changes = useChangeCount(task, diffTargetOf(task, project))
  const materials = task.review?.materials ?? []
  const category = statusById(project, task.statusId)?.category
  // Only a card that arrives while the thread is open slides its sheet out.
  const [fresh] = useState(() => Date.now() - Date.parse(at) < 4000)
  const state = category === 'done' ? 'Approved' : category === 'review' ? 'Ready for review' : 'Review'

  return (
    <article className="task-message" data-author="agent">
      <header className="task-message__head">
        <Avatar name={name} kind="agent" size={20} />
        <span className="task-message__name">{name}</span>
        <Time iso={at} />
      </header>
      <div className="task-message__content">
        <div className="review-card" data-fresh={fresh || undefined}>
          <button type="button" className="review-card__open" onClick={() => openReview(task.id)} aria-label={`Open the review of ${task.title}`}>
            <ReviewDocument sheets={Math.min(materials.length, MAX_BACK_SHEETS)} diff={!!changes || materials.some((m) => m.kind === 'diff')} />
            <span className="review-card__text">
              <span className="review-card__title">{task.review?.brief?.headline ?? task.title}</span>
              <span className="review-card__meta">
                <span>{state}</span>
                <Summary changes={changes} materials={materials} />
              </span>
            </span>
            <span className="review-card__action">
              Open
              <Kbd>{REVIEW_OPEN_BINDING.toUpperCase()}</Kbd>
            </span>
          </button>
          {materials.length > 0 && (
            <ul className="review-card__materials" aria-label="Review materials">
              {materials.map((material) => (
                <li key={material.id}>
                  <MaterialRow task={task} project={project} material={material} />
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </article>
  )
}

function Summary({ changes, materials }: { changes: ChangeCount | null | undefined; materials: ReviewMaterial[] }) {
  return (
    <>
      {changes && (
        <>
          <span className="review-card__dot">·</span>
          <span>{changes.files === 1 ? '1 file' : `${changes.files} files`}</span>
          <DiffStat count={changes} />
        </>
      )}
      {materials.length > 0 && (
        <>
          <span className="review-card__dot">·</span>
          <span>{materials.length === 1 ? '1 material' : `${materials.length} materials`}</span>
        </>
      )}
    </>
  )
}

/** One material: a diff opens the review on it, a file or link opens on its own. */
function MaterialRow({ task, project, material }: { task: Task; project: Project; material: ReviewMaterial }) {
  const count = useChangeCount(task, materialTargetOf(task, project, material))
  const body = (icon: React.ReactNode, meta: React.ReactNode) => (
    <>
      {icon}
      <span className="review-card__material-title">{material.title}</span>
      {material.note && <span className="review-card__material-note">{material.note}</span>}
      <span className="review-card__material-meta">{meta}</span>
    </>
  )
  switch (material.kind) {
    case 'diff':
      return (
        <button type="button" className="review-card__material" onClick={() => openReview(task.id, material.id)} title={`${material.base} → ${material.head}`}>
          {body(<GitCompareArrows size={14} />, count ? <DiffStat count={count} /> : null)}
        </button>
      )
    case 'file':
      return (
        <a className="review-card__material" href={material.attachment.url} target="_blank" rel="noreferrer" title={material.attachment.name}>
          {body(<FileText size={14} />, formatBytes(material.attachment.size))}
        </a>
      )
    case 'link':
      return (
        <a className="review-card__material" href={material.url} target="_blank" rel="noreferrer" title={material.url}>
          {body(<ExternalLink size={14} />, linkLabel(material.url))}
        </a>
      )
  }
}

/**
 * A small sheet of paper with a folded corner, a little askew. Each material
 * (up to two) tucks another sheet behind it, and a review with a diff gets an
 * added and a removed line. Hovering the card lifts the sheet and fans the stack.
 */
function ReviewDocument({ sheets, diff }: { sheets: number; diff: boolean }) {
  return (
    <svg className="review-doc" viewBox="0 0 56 60" width="56" height="60" aria-hidden="true">
      {sheets > 1 && <rect className="review-doc__back review-doc__back--2" x="13" y="7" width="30" height="40" rx="4" />}
      {sheets > 0 && <rect className="review-doc__back review-doc__back--1" x="13" y="7" width="30" height="40" rx="4" />}
      <g className="review-doc__front">
        <path className="review-doc__sheet" d="M17 9h15l9 9v25a4 4 0 0 1-4 4H17a4 4 0 0 1-4-4V13a4 4 0 0 1 4-4z" />
        <path className="review-doc__fold" d="M32 9v6a3 3 0 0 0 3 3h6" />
        <path className="review-doc__line review-doc__line--title" d="M18 19h8" />
        <path className="review-doc__line" d="M18 25h18" />
        <path className={diff ? 'review-doc__line review-doc__line--add' : 'review-doc__line'} d="M18 30h14" />
        <path className={diff ? 'review-doc__line review-doc__line--del' : 'review-doc__line'} d="M18 35h17" />
        <path className="review-doc__line" d="M18 40h10" />
      </g>
    </svg>
  )
}

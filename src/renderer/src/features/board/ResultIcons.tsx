import { useMemo } from 'react'
import { AlertCircle, BookMarked, FileDiff, FileText, GitCompareArrows, GitPullRequest, ImageIcon, Link2, ListChecks, NotebookPen, Video, type Icon } from '@/ds/icons'
import type { Task } from '@shared/types'
import { Tooltip, cx } from '@/ds'
import { describeResults, reviewResults, type ResultItem } from './progress'
import './ResultIcons.css'

const ICONS: Record<ResultItem['kind'], Icon> = {
  changes: FileDiff,
  diffs: GitCompareArrows,
  screenshots: ImageIcon,
  recordings: Video,
  files: FileText,
  links: Link2,
  pr: GitPullRequest,
  tests: ListChecks,
  proposals: NotebookPen,
  reads: BookMarked,
}

/** What came back from a task's work (see reviewResults), kept in step with its thread. */
export function useReviewResults(task: Task, options?: { pr?: boolean }): ResultItem[] {
  const pr = options?.pr ?? true
  return useMemo(() => reviewResults(task, { pr }), [task.thread, task.reads, task.review, task.pr, task.description, pr])
}

/**
 * What came back, read at a glance: one small icon per kind of result, with a
 * count when there are several. Hovering says it in words.
 */
export function ResultIcons({ items, className }: { items: ResultItem[]; className?: string }) {
  if (!items.length) return null
  const label = describeResults(items)
  return (
    <Tooltip label={label}>
      <span className={cx('result-icons', className)} role="img" aria-label={label}>
        {items.map((item) => {
          const Glyph = item.failed ? AlertCircle : ICONS[item.kind]
          return (
            <span key={item.kind} className="result-icons__item" data-kind={item.kind} data-failed={item.failed || undefined}>
              <Glyph size={12} />
              {item.badge && <span className="result-icons__count">{item.badge}</span>}
            </span>
          )
        })}
      </span>
    </Tooltip>
  )
}

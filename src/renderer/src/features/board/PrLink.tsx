import { useMemo } from 'react'
import { GitPullRequest } from '@/ds/icons'
import type { Task } from '@shared/types'
import { Button, Tooltip, formatShortcut } from '@/ds'
import { prStateLabel, prTone, taskPrLink, type TaskPrLink } from './taskPr'
import './PrLink.css'

/** G then H: go to GitHub, for the open task or the focused card. */
export const OPEN_PR_BINDING = 'g h'

const keys = OPEN_PR_BINDING.split(' ')
  .map((step) => formatShortcut(step).join(''))
  .join(' then ')

/** Opens the pull request in the browser: the app window hands web links to the system (see main/window.ts). */
export function openPr(pr: Pick<TaskPrLink, 'url'>): void {
  window.open(pr.url, '_blank', 'noopener,noreferrer')
}

/** The task's pull request, if it has one (see taskPr.ts). */
export function useTaskPr(task: Task): TaskPrLink | undefined {
  return useMemo(() => taskPrLink(task), [task.pr, task.thread, task.review?.materials, task.description])
}

const hint = (pr: TaskPrLink) => (pr.title ? `Open “${pr.title}” on GitHub` : `Open pull request #${pr.number} on GitHub`)

/** In the task header, next to Review: the task's one PR control. Its state (Draft, Merged…) is in the tooltip. */
export function PrHeaderButton({ task }: { task: Task }) {
  const pr = useTaskPr(task)
  if (!pr) return null
  const state = prStateLabel(pr)
  return (
    <Tooltip label={state ? `${hint(pr)} · ${state}` : hint(pr)} shortcut={OPEN_PR_BINDING}>
      <Button size="sm" variant="secondary" className="pr-link" data-tone={prTone(pr)} icon={<GitPullRequest />} aria-label={hint(pr)} onClick={() => openPr(pr)}>
        #{pr.number}
      </Button>
    </Tooltip>
  )
}

/** On a board card: a small chip that opens the PR without opening the task. */
export function PrCardChip({ task }: { task: Task }) {
  const pr = useTaskPr(task)
  if (!pr) return null
  const state = prStateLabel(pr)
  return (
    <button
      type="button"
      className="pr-link pr-link--chip"
      data-tone={prTone(pr)}
      title={`${hint(pr)}${state ? ` · ${state}` : ''} (${keys})`}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation()
        openPr(pr)
      }}
    >
      <GitPullRequest size={12} />
      <span>#{pr.number}</span>
    </button>
  )
}

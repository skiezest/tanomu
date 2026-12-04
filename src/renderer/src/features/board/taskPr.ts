import { findPrUrl, parsePrUrl, type PullRequestState } from '@shared/pull-requests'
import type { Task } from '@shared/types'

/**
 * The pull request a task points at, to open on GitHub in one step: the one
 * Scop watches for it, else a link its agent posted, a link among its review
 * materials, or one in its description.
 */
export interface TaskPrLink {
  url: string
  number: number
  /** Known only for the PR Scop watches. */
  state?: PullRequestState
  isDraft?: boolean
  reviewDecision?: string
  title?: string
}

type PrSources = Pick<Task, 'pr' | 'thread' | 'review' | 'description'>

export function taskPrLink(task: PrSources): TaskPrLink | undefined {
  if (task.pr) {
    const { url, number, state, isDraft, reviewDecision, title } = task.pr
    return { url, number, state, isDraft, reviewDecision, title }
  }
  const material = task.review?.materials?.findLast((m) => m.kind === 'link' && findPrUrl(m.url))
  const url = postedPrUrl(task) ?? (material?.kind === 'link' ? findPrUrl(material.url) : undefined) ?? findPrUrl(task.description)
  const number = url && parsePrUrl(url)?.number
  return url && number ? { url, number } : undefined
}

/** A PR link the task's agent posted or printed, newest first. */
export function postedPrUrl(task: Pick<Task, 'thread'>): string | undefined {
  for (let i = task.thread.length - 1; i >= 0; i--) {
    const entry = task.thread[i]
    const text = entry.kind === 'message' && entry.author === 'agent' ? entry.text : entry.kind === 'tool' ? `${entry.summary}\n${entry.detail ?? ''}` : ''
    const url = text && findPrUrl(text)
    if (url) return url
  }
  return undefined
}

/** "Draft", "Open", "Approved", "Changes requested", "Merged", "Closed"; nothing for a PR Scop hasn't read. */
export function prStateLabel(pr: TaskPrLink): string | undefined {
  if (!pr.state) return undefined
  if (pr.state === 'MERGED') return 'Merged'
  if (pr.state === 'CLOSED') return 'Closed'
  if (pr.isDraft) return 'Draft'
  if (pr.reviewDecision === 'APPROVED') return 'Approved'
  if (pr.reviewDecision === 'CHANGES_REQUESTED') return 'Changes requested'
  return 'Open'
}

/** For colour, which is kept for status: draft, open, approved, changes, merged, closed. */
export function prTone(pr: TaskPrLink): 'unknown' | 'draft' | 'open' | 'approved' | 'changes' | 'merged' | 'closed' {
  const label = prStateLabel(pr)
  return label === 'Changes requested' ? 'changes' : ((label?.toLowerCase() as 'draft' | 'open' | 'approved' | 'merged' | 'closed' | undefined) ?? 'unknown')
}

/**
 * The links a result shows, without the task's own PR: that one has its button
 * in the task's header. Matched by repository and number, so `/files` or a
 * trailing slash on the link doesn't make it look like another PR.
 */
export function withoutTaskPr(links: string[], pr: Pick<TaskPrLink, 'url'> | undefined): string[] {
  const own = pr && parsePrUrl(pr.url)
  if (!own) return links
  return links.filter((url) => {
    const link = parsePrUrl(url)
    return !link || link.number !== own.number || link.owner.toLowerCase() !== own.owner.toLowerCase() || link.name.toLowerCase() !== own.name.toLowerCase()
  })
}

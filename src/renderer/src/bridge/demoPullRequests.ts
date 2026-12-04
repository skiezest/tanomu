import type { ScopBridge } from '@shared/bridge'
import { parsePrUrl, type PrEvent, type PrFeedback, type PullRequestInfo } from '@shared/pull-requests'
import type { ID } from '@shared/types'
import { newId, now } from '@/state/ids'

const POLL_MS = 15_000
const FIRST_REVIEW_MS = 6_000

interface DemoPr {
  pr: PullRequestInfo
  feedback: PrFeedback[]
}

/**
 * Pull requests in the browser build: a task whose demo agent posted a PR link
 * gets two reviewer comments a few seconds later, so the PR review stage can be tried.
 */
export function createWebPullRequests(): ScopBridge['pr'] & { resolve(keys: string[]): void } {
  const listeners = new Set<(event: PrEvent) => void>()
  const emit = (event: PrEvent) => listeners.forEach((listener) => listener(event))
  const prs = new Map<ID, DemoPr>()
  let watched = new Set<ID>()
  const send = (taskId: ID) => {
    const demo = prs.get(taskId)
    if (demo && watched.has(taskId)) emit({ type: 'update', taskId, pr: demo.pr, feedback: demo.feedback })
  }
  window.setInterval(() => watched.forEach(send), POLL_MS)
  const change = (url: string, fn: (pr: PullRequestInfo) => PullRequestInfo) => {
    for (const [taskId, demo] of prs) {
      if (demo.pr.url !== url) continue
      demo.pr = fn(demo.pr)
      send(taskId)
    }
  }

  return {
    async watch(targets) {
      watched = new Set(targets.map((t) => t.taskId))
      for (const target of targets) {
        const parsed = target.url ? parsePrUrl(target.url) : undefined
        if (!parsed || prs.has(target.taskId)) continue
        prs.set(target.taskId, { pr: { number: parsed.number, url: target.url!, title: 'Demo pull request', state: 'OPEN', isDraft: true, reviewDecision: 'REVIEW_REQUIRED' }, feedback: [] })
        window.setTimeout(() => send(target.taskId), 600)
        window.setTimeout(() => {
          const demo = prs.get(target.taskId)
          if (!demo) return
          demo.feedback = reviewerComments(target.url!)
          send(target.taskId)
        }, FIRST_REVIEW_MS)
      }
    },
    async markReady(_cwd, url) {
      change(url, (pr) => ({ ...pr, isDraft: false }))
    },
    async merge(_cwd, url) {
      change(url, (pr) => ({ ...pr, isDraft: false, state: 'MERGED' }))
    },
    resolve(keys) {
      for (const demo of prs.values()) demo.feedback = demo.feedback.filter((f) => !keys.includes(f.key))
    },
    onEvent(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

function reviewerComments(url: string): PrFeedback[] {
  const at = now()
  return [
    {
      key: newId(),
      source: 'thread',
      threadId: newId(),
      author: 'maya',
      path: 'App/Sources/Home/HomeView.swift',
      line: 42,
      url: `${url}#discussion_r1`,
      createdAt: at,
      body: 'This spacing should come from the design system (`Spacing.medium`) rather than a literal `16`.',
    },
    {
      key: newId(),
      source: 'comment',
      author: 'jonas',
      url: `${url}#issuecomment-2`,
      createdAt: at,
      body: 'Could you add a snapshot test for the empty state too?',
    },
  ]
}

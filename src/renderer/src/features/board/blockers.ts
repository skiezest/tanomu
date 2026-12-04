import { useMemo } from 'react'
import { blockersOf, listKeys, openBlockers, releasable } from '@shared/blockers'
import type { AccentName, ID, StatusCategory, Task } from '@shared/types'
import { newId, now } from '@/state/ids'
import { linkBoardOf, useScop } from '@/state/store'
import { startAgent } from './agentActions'
import { isAgentBusy } from './taskMeta'

/**
 * Starts tasks held for their blockers once the last one is merged (see
 * shared/blockers.ts). Watches the board, so a blocker approved here, merged on
 * GitHub or unlinked by the Delegate all release it the same way. Called once at launch.
 */
export function startBlockerWatching(): void {
  const check = () => {
    for (const task of releasable(linkBoardOf(useScop.getState()))) {
      if (!isAgentBusy(task)) release(task.id)
    }
  }
  useScop.subscribe(check)
  check()
}

function release(taskId: ID) {
  const store = useScop.getState()
  const task = store.tasks.find((t) => t.id === taskId)
  if (!task?.startWhenUnblocked) return
  // Cleared first, so the change this makes doesn't release it twice.
  store.updateTask(taskId, { startWhenUnblocked: undefined })
  const merged = blockersOf(task, linkBoardOf(store)).map((b) => b.key)
  const text = merged.length
    ? `${listKeys(merged)} ${merged.length === 1 ? 'is' : 'are'} merged, so Tanomu started this task.`
    : 'Nothing holds this task any more, so Tanomu started it.'
  store.appendEntry(taskId, { kind: 'event', id: newId(), createdAt: now(), text, tone: 'success' })
  void startAgent(taskId, undefined, 'delegate')
}

/** What holds a task, for a card or a ticket row: one line, whatever the number of blockers. */
export interface Waiting {
  /** "SCP-12", "SCP-12 and SCP-13". */
  keys: string
  count: number
  /** With one blocker: where it stands ("Review", "PR #12 open") and its column, for a status icon. */
  where?: { text: string; category: StatusCategory; color: AccentName }
}

/** The blockers still holding the task. Read as one string, so a card re-renders only when they change. */
export function useWaiting(task: Pick<Task, 'blockedBy'>): Waiting | undefined {
  const json = useScop((s) => {
    const open = task.blockedBy?.length ? openBlockers(task, linkBoardOf(s)) : []
    if (!open.length) return ''
    const status = open[0].project.statuses.find((x) => x.id === open[0].task.statusId)
    const waiting: Waiting = {
      keys: listKeys(open.map((b) => b.key)),
      count: open.length,
      where: open.length === 1 ? { text: open[0].waitingOn, category: status?.category ?? 'backlog', color: status?.color ?? 'gray' } : undefined,
    }
    return JSON.stringify(waiting)
  })
  return useMemo(() => (json ? (JSON.parse(json) as Waiting) : undefined), [json])
}

/** "Starts once SCP-12 is merged." */
export const startsOnce = (waiting: Waiting) => `Starts once ${waiting.keys} ${waiting.count === 1 ? 'is' : 'are'} merged.`

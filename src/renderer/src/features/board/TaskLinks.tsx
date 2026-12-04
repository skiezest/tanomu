import { useMemo } from 'react'
import { blockersOf, dependentsOf, keyOf } from '@shared/blockers'
import type { AccentName, ID, Project, StatusCategory, Task } from '@shared/types'
import { StatusIcon, Tooltip } from '@/ds'
import { linkBoardOf, useScop } from '@/state/store'
import './TaskLinks.css'

interface Link {
  id: ID
  key: string
  title: string
  /** Where a blocker stands while it still holds the task; empty once merged, and for the tasks this one blocks. */
  waitingOn: string
  merged: boolean
  category: StatusCategory
  color: AccentName
}

/**
 * The tasks this one builds on (it waits until they are merged) and the ones that
 * build on it. Read as one string, so the sidebar re-renders only when a link changes.
 */
export function useTaskLinks(task: Task): { blockers: Link[]; dependents: Link[] } {
  const json = useScop((s) => {
    if (!task.blockedBy?.length && !s.tasks.some((t) => t.blockedBy?.includes(task.id))) return ''
    const board = linkBoardOf(s)
    const link = (t: Task, project: Project, merged: boolean, waitingOn: string): Link => {
      const status = project.statuses.find((x) => x.id === t.statusId)
      return { id: t.id, key: keyOf(project, t), title: t.title, merged, waitingOn, category: status?.category ?? 'backlog', color: status?.color ?? 'gray' }
    }
    return JSON.stringify({
      blockers: blockersOf(task, board).map((b) => link(b.task, b.project, b.merged, b.waitingOn)),
      dependents: dependentsOf(task.id, s.tasks).flatMap((t) => {
        const project = s.projects.find((p) => p.id === t.projectId)
        return project ? [link(t, project, false, '')] : []
      }),
    })
  })
  return useMemo(() => (json ? JSON.parse(json) : { blockers: [], dependents: [] }), [json])
}

/** One linked task: its status, key and title. Opens it; the tooltip says whether a blocker is merged. `shortcut` names the key that opens it. */
export function TaskLinkButton({ link, blocker, shortcut }: { link: Link; blocker?: boolean; shortcut?: string }) {
  const state = blocker ? (link.merged ? 'Merged' : `Not merged · ${link.waitingOn}`) : undefined
  return (
    <Tooltip label={state ? `${link.title} · ${state}` : link.title} shortcut={shortcut}>
      <button type="button" className="board-pill board-pill--row task-link" data-merged={link.merged || undefined} onClick={() => useScop.getState().navigate({ kind: 'task', taskId: link.id })}>
        <StatusIcon category={link.category} color={link.color} />
        <span className="task-link__key">{link.key}</span>
        <span className="board-pill__text task-link__title">{link.title || 'Untitled'}</span>
      </button>
    </Tooltip>
  )
}

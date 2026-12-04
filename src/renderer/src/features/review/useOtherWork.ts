import { useEffect, useState } from 'react'
import type { Project, Task } from '@shared/types'
import { bridge } from '@/bridge'
import { taskKey, useScop } from '@/state/store'
import type { OtherWork } from './risks'
import { diffTargetOf } from './session'

/**
 * The files other open tasks of the project are changing in their own
 * worktrees, so the review can warn about overlaps before you approve. Read
 * once when the review opens; a failed read just means no warning.
 */
export function useOtherWork(task: Task, project: Project): OtherWork[] {
  const [others, setOthers] = useState<OtherWork[]>([])

  useEffect(() => {
    let cancelled = false
    const open = useScop
      .getState()
      .tasks.filter((t) => {
        const category = project.statuses.find((s) => s.id === t.statusId)?.category
        return t.projectId === project.id && t.id !== task.id && t.workspace.worktree && category !== 'done' && category !== 'canceled'
      })
    void Promise.all(
      open.map(async (other) => {
        const target = diffTargetOf(other, project)
        if (!target) return undefined
        const changes = await bridge.review.changes(target).catch(() => undefined)
        return changes && { key: taskKey(project, other), paths: changes.files.flatMap((f) => (f.oldPath ? [f.path, f.oldPath] : [f.path])) }
      }),
    ).then((found) => {
      if (!cancelled) setOthers(found.filter((o): o is OtherWork => !!o?.paths.length))
    })
    return () => {
      cancelled = true
    }
  }, [task.id, project])

  return others
}

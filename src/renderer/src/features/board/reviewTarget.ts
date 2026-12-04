import type { Project, Task } from '@shared/types'
import { useScop } from '@/state/store'
import { statusById } from './taskMeta'

/** The task the keyboard acts on: the open task page, else the focused card on the board. */
export function focusedTask(): { task: Task; project: Project } | undefined {
  const { view, focusedTaskId, tasks, projects } = useScop.getState()
  const id = view.kind === 'task' ? view.taskId : view.kind === 'board' ? focusedTaskId : undefined
  const task = id ? tasks.find((t) => t.id === id) : undefined
  const project = task && projects.find((p) => p.id === task.projectId)
  return task && project ? { task, project } : undefined
}

/** That task, when it sits in Review waiting for the user's verdict. */
export function focusedReviewTask(): Task | undefined {
  const found = focusedTask()
  const inReview = found && statusById(found.project, found.task.statusId)?.category === 'review'
  return inReview && found.task.agent.state !== 'running' && found.task.agent.state !== 'queued' ? found.task : undefined
}

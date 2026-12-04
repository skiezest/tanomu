import { isCheckpoint } from '@shared/columns'
import { fallbackColumn, freshName, insertStep, moveColumn } from '@shared/steps'
import type { ID, Project, Status } from '@shared/types'
import { newId } from '@/state/ids'
import { useScop } from '@/state/store'
import { useBoard } from './boardStore'

/**
 * The board's process, edited where you see it: click a column's name and its
 * step editor opens under the header (StepEditor). Every edit saves at once;
 * the next agent to reach the step gets it, a running one too.
 */

export const EDIT_STEP_BINDING = 'e'
export const ADD_STEP_BINDING = 'mod+alt+n'
export const MOVE_STEP_LEFT_BINDING = 'mod+alt+left'
export const MOVE_STEP_RIGHT_BINDING = 'mod+alt+right'
export const DELETE_STEP_BINDING = 'mod+shift+backspace'

/** A step command's binding as the user set it in Settings › Shortcuts, for tooltips. */
export const stepShortcut = (id: string, binding: string): string | undefined => {
  const override = useScop.getState().settings.keybindings[id]
  return override === '' ? undefined : (override ?? binding)
}

const activeProject = (): Project | undefined => {
  const { projects, activeProjectId } = useScop.getState()
  return projects.find((p) => p.id === activeProjectId)
}

/** The column whose step editor is open, when the board shows it. */
export const editingColumn = (): Status | undefined => {
  const id = useBoard.getState().editingColumn?.id
  return id ? activeProject()?.statuses.find((s) => s.id === id) : undefined
}

export const openStepEditor = (statusId: ID, added = false) => useBoard.setState({ editingColumn: { id: statusId, added } })
export const closeStepEditor = () => useBoard.setState({ editingColumn: undefined })

/** What E opens: the focused card's column, else the board's first step, else its first agent column. */
export function columnToEdit(): Status | undefined {
  const { tasks, focusedTaskId } = useScop.getState()
  const project = activeProject()
  if (!project) return undefined
  const focused = tasks.find((t) => t.id === focusedTaskId && t.projectId === project.id)
  return (
    project.statuses.find((s) => s.id === focused?.statusId) ??
    project.statuses.find(isCheckpoint) ??
    project.statuses.find((s) => s.category === 'active')
  )
}

/** A new agent step, right after `after` (see insertStep), with its editor open and its name selected. */
export function addStep(after?: ID): Status | undefined {
  const project = activeProject()
  if (!project) return undefined
  const step: Status = { id: newId(), name: freshName(project.statuses), category: 'active', color: 'yellow', instructions: '' }
  useScop.getState().updateProject(project.id, { statuses: insertStep(project.statuses, step, after) })
  openStepEditor(step.id, true)
  return step
}

export function moveStep(statusId: ID, by: -1 | 1) {
  const project = activeProject()
  if (!project) return
  useScop.getState().reorderStatuses(project.id, moveColumn(project.statuses, statusId, by).map((s) => s.id))
}

/** Deletes a column after the user confirmed it; its tasks move to `fallbackColumn`. */
export function deleteStep(statusId: ID) {
  const project = activeProject()
  const fallback = project && fallbackColumn(project.statuses, statusId)
  if (!project || !fallback) return
  if (useBoard.getState().editingColumn?.id === statusId) closeStepEditor()
  useScop.getState().deleteStatus(project.id, statusId, fallback.id)
}

/** Asks before deleting: the board's confirmation dialog (DeleteStepDialog) takes it from here. */
export function confirmDeleteStep(statusId: ID) {
  closeStepEditor()
  useBoard.setState({ deletingColumnId: statusId })
}

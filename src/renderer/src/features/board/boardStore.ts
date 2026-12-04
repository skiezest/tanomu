import { create } from 'zustand'
import type { ID, Project, TaskLayout } from '@shared/types'
import { useScop } from '@/state/store'
import { focusAfterFolding, groupOf, toggleGroup } from './listView'

interface BoardState {
  /** Status preselected in the create dialog, set by a column's + button. */
  draftStatusId?: ID
  /** Files dropped on the board, waiting for the create dialog to attach them to its draft. */
  draftFiles?: File[]
  showCanceled: boolean
  showLabels: boolean
  /** The card under the pointer. */
  hoveredTaskId?: ID
  /** Whether the focused card was reached with the keyboard (rather than by pointing at it). */
  keyboardFocus: boolean
  /** The card whose inline reply box is open. */
  replyingTaskId?: ID
  /** The column whose step editor is open under its header; `added` when it was just made, so its name is selected. */
  editingColumn?: { id: ID; added?: boolean }
  /** The column the delete confirmation asks about. */
  deletingColumnId?: ID
  /** The card whose right-click menu the keyboard asked for (⇧F10 or the menu key); the card opens it and clears this. */
  cardMenuTaskId?: ID
  /** What the list layout shows, group by group in board order, for the fold commands; unset on the kanban board. */
  list?: { columns: Readonly<Record<ID, readonly ID[]>>; statusIds: readonly ID[] }
}

/** Board-local UI state that the shared store has no business knowing about. */
export const useBoard = create<BoardState>()(() => ({
  showCanceled: false,
  showLabels: true,
  keyboardFocus: false,
}))

/** Opens the inline reply on a card's question ("Reply…"). */
export const openCardReply = (taskId: ID) => {
  useBoard.setState({ replyingTaskId: taskId, keyboardFocus: true })
  useScop.getState().setUi({ focusedTaskId: taskId })
}

export const closeCardReply = () => useBoard.setState({ replyingTaskId: undefined })

/** Opens the create dialog, in a column when one is given, with any files dropped there already attached. */
export function openCreateTask(statusId?: ID, files?: File[]) {
  useBoard.setState({ draftStatusId: statusId, draftFiles: files?.length ? files : undefined })
  useScop.getState().setUi({ createTaskOpen: true })
}

export function closeCreateTask() {
  useBoard.setState({ draftStatusId: undefined, draftFiles: undefined })
  useScop.getState().setUi({ createTaskOpen: false })
}

/** ⌘B, as in Linear: the board's tasks as kanban columns or as a list. */
export const TASK_LAYOUT_BINDING = 'mod+b'

/** Shows the current project's tasks as columns or as a list; each project keeps its own choice. */
export function setTaskLayout(layout: TaskLayout) {
  const { activeProjectId, updateProject } = useScop.getState()
  updateProject(activeProjectId, { taskLayout: layout })
}

/** Folds a list group shut, or opens it. */
export function toggleListGroup(project: Project, statusId: ID) {
  useScop.getState().updateProject(project.id, { collapsedGroups: toggleGroup(project.collapsedGroups, statusId) })
}

/** The open list group the focused row sits in: what ⌥← folds. */
export function focusedListGroup(project: Project | undefined, focusedTaskId: ID | undefined): ID | undefined {
  const list = useBoard.getState().list
  const group = list && focusedTaskId ? groupOf(list.columns, focusedTaskId) : undefined
  return project && group && list?.statusIds.includes(group) && !project.collapsedGroups?.includes(group) ? group : undefined
}

/** ⌥←, as in Finder's list: folds the focused row's group and moves focus to the nearest row still showing. */
export function foldFocusedGroup(project: Project) {
  const { focusedTaskId, setUi, updateProject } = useScop.getState()
  const list = useBoard.getState().list
  const group = focusedListGroup(project, focusedTaskId)
  if (!list || !group) return
  setUi({ focusedTaskId: focusAfterFolding(list.columns, list.statusIds, project.collapsedGroups, group) })
  updateProject(project.id, { collapsedGroups: toggleGroup(project.collapsedGroups, group) })
}

/** ⌥→: opens every folded group. */
export const openAllGroups = (project: Project) => useScop.getState().updateProject(project.id, { collapsedGroups: [] })

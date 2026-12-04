import { useEffect, useMemo, useRef, useState } from 'react'
import { Group, Panel } from 'react-resizable-panels'
import { ChevronDown, ChevronRight, ChevronUp, FileQuestion, GitCompareArrows, MonitorPlay, PanelRight } from '@/ds/icons'
import type { ID, Project, Task } from '@shared/types'
import { Button, EmptyState, IconButton, IslandHeader, PANE_ROOM, Peek, Splitter, Tooltip, chordFromEvent, isTypingTarget, peekPane, togglePane, useNarrowPane } from '@/ds'
import { STAGE_PANE, STAGE_TOGGLE_BINDING, StagePane, showStage, toggleStage, useStageOpen } from '@/features/stage'
import { REVIEW_OPEN_BINDING, TaskResult, canReview, openReview } from '@/features/review'
import { taskKey, useScop, useTask } from '@/state/store'
import { startAgent } from './agentActions'
import { create } from 'zustand'
import { DropOverlay } from './Attachments'
import { Composer } from './Composer'
import { PrHeaderButton } from './PrLink'
import { TaskContext } from './TaskContext'
import { TaskDocument } from './TaskDocument'
import { TaskSidebar, type SidebarField } from './TaskSidebar'
import { Thread, useStickToBottom } from './Thread'
import { JumpToLatest } from './JumpToLatest'
import { StopAgentButton } from './StopAgent'
import { boardOrder } from './taskMeta'
import { useAttachFiles, useFileDrop } from './useAttachFiles'
import { useScrollCover } from './useScrollCover'
import './TaskView.css'

const backToBoard = () => useScop.getState().navigate({ kind: 'board' })

/** The properties' id among the side panes (ds/useNarrow). A task view too narrow for them keeps them behind a button. */
export const PROPERTIES_PANE = 'task-properties'
export const PROPERTIES_BINDING = 'mod+shift+i'

/** Opens or closes the task's properties over a task view too narrow to show them beside it. */
export function toggleProperties() {
  togglePane(PROPERTIES_PANE, () => {})
}

/** A sidebar picker asked for from outside the page (the command palette, a registered shortcut). */
const useFieldRequest = create<{ field?: SidebarField }>(() => ({}))
export const openTaskField = (field: SidebarField) => useFieldRequest.setState({ field })

/** The task page: the document and its activity on the left, properties and the agent on the right. */
export function TaskView({ taskId }: { taskId: ID }) {
  const task = useTask(taskId)
  const project = useScop((s) => (task ? s.projects.find((p) => p.id === task.projectId) : undefined))

  if (!task || !project) {
    return (
      <>
        <IslandHeader />
        <EmptyState icon={<FileQuestion />} title="This task no longer exists" actions={<Button variant="secondary" onClick={backToBoard}>Back to board</Button>}>
          It may have been deleted.
        </EmptyState>
      </>
    )
  }
  return <TaskPage key={task.id} task={task} project={project} />
}

function TaskPage({ task, project }: { task: Task; project: Project }) {
  const scroll = useRef<HTMLDivElement>(null)
  const view = useRef<HTMLDivElement>(null)
  useScrollCover(scroll, measureComposerCover)
  // Opening a task lands on its latest message; TaskPage is keyed by task, so each one starts there.
  useStickToBottom(scroll)
  const [openField, setOpenField] = useState<SidebarField>()
  const { prev, next } = useNeighbours(task, project)
  const go = (id?: ID) => id && useScop.getState().navigate({ kind: 'task', taskId: id })
  const stage = useStageOpen(task)
  // Each right-hand pane stays beside the task while there's room for it, else waits behind its button and opens over the task.
  const stagePane = useNarrowPane(STAGE_PANE, view, PANE_ROOM.stage, stage.open)
  // Properties live where the Stage opens, so beside the task they show while it's closed.
  const properties = useNarrowPane(PROPERTIES_PANE, view, PANE_ROOM.taskProperties, !stage.open)
  // Asking for one (s, p, l) brings them back.
  const showField = (field: SidebarField) => {
    if (properties.narrow) peekPane(PROPERTIES_PANE)
    else if (stage.open) toggleStage(task.id, false)
    setOpenField(field)
  }
  const sidebar = <TaskSidebar task={task} project={project} openField={openField} onOpenFieldChange={setOpenField} />
  const stageShown = stagePane.narrow ? stagePane.mode === 'peek' : stage.open
  useTaskKeys({ task, prev, next, go, openField: showField })
  const requested = useFieldRequest((s) => s.field)
  useEffect(() => {
    if (!requested) return
    useFieldRequest.setState({ field: undefined })
    showField(requested)
    // Only a new request matters; showField is rebuilt every render.
  }, [requested])

  const attach = useAttachFiles(project.id)
  const drop = useFileDrop(async (files) => {
    const added = await attach(files)
    const latest = useScop.getState().tasks.find((t) => t.id === task.id)
    if (latest && added.length) useScop.getState().updateTask(task.id, { attachments: [...latest.attachments, ...added] })
  })

  return (
    <>
      <IslandHeader
        title={
          <nav className="task-crumbs" aria-label="Breadcrumb">
            <button type="button" className="task-crumbs__link" onClick={backToBoard}>
              {project.name}
            </button>
            <ChevronRight size={14} className="task-crumbs__sep" />
            <span className="task-crumbs__key">{taskKey(project, task)}</span>
            <span className="task-crumbs__title">{task.title}</span>
          </nav>
        }
        actions={
          <>
            <Tooltip label="Previous task" shortcut="k">
              <IconButton size="sm" icon={<ChevronUp />} label="Previous task" disabled={!prev} onClick={() => go(prev)} />
            </Tooltip>
            <Tooltip label="Next task" shortcut="j">
              <IconButton size="sm" icon={<ChevronDown />} label="Next task" disabled={!next} onClick={() => go(next)} />
            </Tooltip>
            <StopAgentButton task={task} kind="label" />
            <PrHeaderButton task={task} />
            {canReview(task) && (
              <Tooltip label="The full review: brief, diff and line comments" shortcut={REVIEW_OPEN_BINDING}>
                <Button size="sm" variant="secondary" icon={<GitCompareArrows />} onClick={() => openReview(task.id)}>
                  Review
                </Button>
              </Tooltip>
            )}
            <span className="task-header__divider" />
            {properties.narrow && (
              <Tooltip label={properties.mode === 'peek' ? 'Hide properties' : 'Show properties'} shortcut={PROPERTIES_BINDING}>
                <IconButton size="sm" icon={<PanelRight />} label="Properties" active={properties.mode === 'peek'} data-peek-toggle={PROPERTIES_PANE} onClick={toggleProperties} />
              </Tooltip>
            )}
            <Tooltip label={stageShown ? 'Hide the Stage' : 'Show the Stage'} shortcut={STAGE_TOGGLE_BINDING}>
              <IconButton size="sm" icon={<MonitorPlay />} label="Stage" active={stageShown} data-peek-toggle={STAGE_PANE} onClick={() => showStage(task.id, !stageShown)} />
            </Tooltip>
          </>
        }
      />
      <div ref={view} className="task-view">
        <Group orientation="horizontal" className="task-view__panels">
          <Panel id="task-main" minSize={320}>
            <div ref={scroll} className="task-view__main" {...drop.handlers}>
              <div className="task-view__column">
                <div className="task-view__content">
                  <TaskDocument task={task} project={project} />
                  <TaskResult task={task} project={project} />
                  <TaskContext task={task} project={project} />
                  <Thread task={task} project={project} scrollRef={scroll} />
                </div>
                <JumpToLatest scrollRef={scroll} />
                <Composer task={task} project={project} />
              </div>
              <DropOverlay visible={drop.dragging} label="Drop to attach to this task" />
            </div>
          </Panel>
          {stagePane.mode === 'split' && (
            <>
              <Splitter />
              <Panel id="task-stage" defaultSize={`${stage.size}%`} minSize={340} collapsible onResize={stage.onResize}>
                <StagePane task={task} project={project} />
              </Panel>
            </>
          )}
        </Group>
        {properties.mode === 'split' && sidebar}
        {stagePane.mode === 'peek' && (
          <Peek id={STAGE_PANE} label="Stage" className="task-view__stage-peek">
            <StagePane task={task} project={project} />
          </Peek>
        )}
        {properties.mode === 'peek' && (
          <Peek id={PROPERTIES_PANE} label="Properties" className="task-view__properties-peek">
            {sidebar}
          </Peek>
        )}
      </div>
    </>
  )
}

/** Previous and next task in board order, for j/k and the header arrows. */
function useNeighbours(task: Task, project: Project) {
  const tasks = useScop((s) => s.tasks)
  return useMemo(() => {
    const ordered = boardOrder(project, tasks).filter((t) => {
      const category = project.statuses.find((s) => s.id === t.statusId)?.category
      return category !== 'canceled' || t.id === task.id
    })
    const index = ordered.findIndex((t) => t.id === task.id)
    return { prev: ordered[index - 1]?.id, next: ordered[index + 1]?.id }
  }, [tasks, project, task.id])
}

interface TaskKeysOptions {
  task: Task
  prev?: ID
  next?: ID
  go: (id?: ID) => void
  openField: (field: SidebarField) => void
}

/** Esc closes, j/k step through tasks, s/p/l open pickers, ⌘↵ starts the agent. */
function useTaskKeys(options: TaskKeysOptions) {
  const latest = useRef(options)
  latest.current = options

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || useScop.getState().createTaskOpen) return
      const { task, prev, next, go, openField } = latest.current
      const chord = chordFromEvent(event)
      if (chord === 'mod+enter') {
        event.preventDefault()
        void startAgent(task.id)
        return
      }
      if (isTypingTarget(event.target) || (event.target as HTMLElement).closest?.('[role="dialog"]')) return
      const actions: Record<string, () => void> = {
        escape: backToBoard,
        j: () => go(next),
        k: () => go(prev),
        s: () => openField('status'),
        p: () => openField('priority'),
        l: () => openField('labels'),
      }
      const action = actions[chord]
      if (action) {
        event.preventDefault()
        action()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])
}

/** Where the reply box's top (its fade) falls inside the thread content above it. */
function measureComposerCover(scroller: HTMLElement): number | undefined {
  const content = scroller.querySelector('.task-view__content')
  const composer = scroller.querySelector('.task-composer')
  if (!content || !composer) return undefined
  return composer.getBoundingClientRect().top - content.getBoundingClientRect().top
}

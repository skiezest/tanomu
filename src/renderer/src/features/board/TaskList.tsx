import { memo, type CSSProperties } from 'react'
import { useDroppable } from '@dnd-kit/core'
import { SortableContext, useSortable, type SortingStrategy } from '@dnd-kit/sortable'
import { motion, useReducedMotion } from 'motion/react'
import { AlertCircle, ArrowRight, Ban, ChevronRight, Plus } from '@/ds/icons'
import type { ID, Project, Status, Task } from '@shared/types'
import { Avatar, Badge, IconButton, Morph, PriorityIcon, StatusIcon, accent, cx, priorityLabels, spring } from '@/ds'
import { taskKey, useScop } from '@/state/store'
import { PulseDot } from './AgentPulse'
import { useWaiting } from './blockers'
import { openCreateTask, toggleListGroup } from './boardStore'
import { isCollapsed, rowActivity, visibleRows, type RowActivity } from './listView'
import { PrCardChip } from './PrLink'
import { phaseOf } from './progress'
import { ResultIcons, useReviewResults } from './ResultIcons'
import { StopAgentButton } from './StopAgent'
import { useCardHandlers } from './TaskCard'
import { openQuestionOf, statusById } from './taskMeta'
import { useNow } from './time'
import type { CardMenu } from './useBoardKeys'
import './TaskList.css'

/** Rows never shift with transforms while dragging: the lists reorder live and motion's layout animation moves them. */
const noShift: SortingStrategy = () => null

interface TaskListProps {
  project: Project
  statuses: Status[]
  /** Status id → the task ids it shows, in order (the board's columns, as dragged). */
  columns: Record<ID, ID[]>
  tasksById: Map<ID, Task>
  showLabels: boolean
  /** Rows held here on their way to another status: task id → destination status id. */
  pending: Map<ID, ID>
  /** The group a dragged row hovers, coming from another. */
  receiving?: ID
  /** The row being dragged, which a folded group still shows while it passes through. */
  dragging?: ID
  openMenu: (menu: CardMenu, taskId: ID) => void
}

/**
 * The board as a list, the way Linear lays one out: a sticky header per status
 * (in the board's column order) that folds its group shut, and one dense row per task.
 * Rows are the board's cards in another shape: they open, take the keyboard, drag
 * between groups and glide when an agent moves them.
 */
export function TaskList({ project, statuses, columns, tasksById, showLabels, pending, receiving, dragging, openMenu }: TaskListProps) {
  return (
    <div className="task-list">
      {statuses.map((status) => (
        <ListGroup
          key={status.id}
          status={status}
          project={project}
          ids={columns[status.id] ?? []}
          tasksById={tasksById}
          showLabels={showLabels}
          pending={pending}
          receiving={receiving === status.id}
          dragging={dragging}
          openMenu={openMenu}
        />
      ))}
    </div>
  )
}

interface ListGroupProps extends Omit<TaskListProps, 'statuses' | 'columns' | 'receiving'> {
  status: Status
  ids: ID[]
  receiving: boolean
}

const ListGroup = memo(function ListGroup({ status, project, ids, tasksById, showLabels, pending, receiving, dragging, openMenu }: ListGroupProps) {
  const { setNodeRef } = useDroppable({ id: status.id })
  const collapsed = isCollapsed(project, status.id)
  const rows = visibleRows(ids, collapsed, dragging)
  const statusOf = (id: ID | undefined) => project.statuses.find((s) => s.id === id)
  return (
    <section
      ref={setNodeRef}
      className="task-list__group"
      data-category={status.category}
      data-collapsed={collapsed || undefined}
      data-empty={ids.length === 0 || undefined}
      data-receiving={receiving || undefined}
      aria-label={status.name}
      // The header's band takes a breath of the status colour, as Linear's do.
      style={{ ['--group-color' as string]: accent(status.color) } as CSSProperties}
    >
      <header className="task-list__header">
        <button
          type="button"
          className="task-list__toggle"
          aria-expanded={!collapsed}
          aria-label={`${status.name}, ${ids.length} ${ids.length === 1 ? 'task' : 'tasks'}`}
          onClick={() => toggleListGroup(project, status.id)}
        >
          <StatusIcon category={status.category} color={status.color} />
          <span className="task-list__name">{status.name}</span>
          <span className="task-list__count">
            <Morph>{String(ids.length)}</Morph>
          </span>
          <ChevronRight size={10} className="task-list__chevron" />
        </button>
        <IconButton className="task-list__add" size="sm" icon={<Plus />} label={`New task in ${status.name}`} onClick={() => openCreateTask(status.id)} />
      </header>
      <SortableContext id={status.id} items={rows} strategy={noShift}>
        <div className="task-list__rows">
          {rows.map((id) => {
            const task = tasksById.get(id)
            return (
              task && (
                <TaskRow
                  key={id}
                  task={task}
                  project={project}
                  showLabels={showLabels}
                  movingTo={statusOf(pending.get(id))}
                  openMenu={openMenu}
                />
              )
            )
          })}
        </div>
      </SortableContext>
    </section>
  )
})

interface TaskRowProps {
  task: Task
  project: Project
  showLabels: boolean
  /** The task already belongs in another status; its row waits here until the user lets go of it. */
  movingTo?: Status
  openMenu: (menu: CardMenu, taskId: ID) => void
}

const TaskRow = memo(function TaskRow({ task, project, showLabels, movingTo, openMenu }: TaskRowProps) {
  const focused = useScop((s) => s.focusedTaskId === task.id)
  const { setNodeRef, attributes, listeners, isDragging } = useSortable({ id: task.id })
  const row = useCardHandlers(task, project, focused)
  const still = useReducedMotion() ?? false
  return (
    <motion.div
      ref={(el: HTMLDivElement | null) => {
        row.node.current = el
        setNodeRef(el)
      }}
      layout="position"
      layoutId={`task-row-${task.id}`}
      transition={still ? { duration: 0 } : spring.glide}
      onLayoutAnimationStart={() => row.node.current?.setAttribute('data-gliding', 'true')}
      onLayoutAnimationComplete={() => row.node.current?.removeAttribute('data-gliding')}
      className="task-row-slot"
      data-task-id={task.id}
      data-file-over={row.fileOver || undefined}
      {...row.handlers}
      {...attributes}
      {...listeners}
      tabIndex={-1}
    >
      <TaskRowBody task={task} project={project} showLabels={showLabels} focused={focused} placeholder={isDragging} movingTo={movingTo} openMenu={openMenu} />
      {row.menu}
    </motion.div>
  )
})

interface TaskRowBodyProps extends Omit<TaskRowProps, 'openMenu'> {
  focused?: boolean
  /** The slot left behind while the row is dragged. */
  placeholder?: boolean
  /** The copy that follows the pointer. */
  lifted?: boolean
  openMenu?: (menu: CardMenu, taskId: ID) => void
}

/** A task as one line: priority, key, status, title; then what its agent is doing, its labels, PR and age. */
export function TaskRowBody({ task, project, showLabels, focused, placeholder, lifted, movingTo, openMenu }: TaskRowBodyProps) {
  const status = statusById(project, task.statusId)
  const labels = showLabels ? project.labels.filter((l) => task.labelIds.includes(l.id)) : []
  const live = task.agent.state === 'running' || task.agent.state === 'queued'
  // The priority and status marks open their pickers, as S and P do on the focused row.
  const pick = (menu: CardMenu) =>
    openMenu &&
    ((event: React.MouseEvent) => {
      event.stopPropagation()
      useScop.getState().setUi({ focusedTaskId: task.id })
      openMenu(menu, task.id)
    })
  return (
    <div
      className={cx('task-row', lifted && 'task-row--lifted')}
      data-focused={focused || undefined}
      data-placeholder={placeholder || undefined}
      data-live={live || undefined}
    >
      <button type="button" className="task-row__mark" title={`Priority: ${priorityLabels[task.priority]}`} aria-label={`Priority: ${priorityLabels[task.priority]}`} tabIndex={-1} onPointerDown={stop} onClick={pick('priority')}>
        <PriorityIcon priority={task.priority} />
      </button>
      <span className="task-row__key">{taskKey(project, task)}</span>
      <button type="button" className="task-row__mark" title={status ? `Status: ${status.name}` : undefined} aria-label={status ? `Status: ${status.name}` : 'Status'} tabIndex={-1} onPointerDown={stop} onClick={pick('status')}>
        {status && <StatusIcon category={status.category} color={status.color} />}
      </button>
      <span className="task-row__title">{task.title || <span className="task-row__untitled">Untitled</span>}</span>
      <RowActivityCell task={task} project={project} movingTo={movingTo} focused={!!focused} />
      {labels.length > 0 && (
        <span className="task-row__labels">
          {labels.map((label) => (
            <Badge key={label.id} color={label.color} size="sm">
              {label.name}
            </Badge>
          ))}
        </span>
      )}
      <span className="task-row__pr">
        <PrCardChip task={task} />
      </span>
      <RowAge iso={task.updatedAt} />
      <span className="task-row__agent">
        {task.agent.state !== 'idle' && <Avatar name="Tanomu" kind="agent" size={16} />}
        {!lifted && !placeholder && <StopAgentButton task={task} className="task-row__stop" />}
      </span>
    </div>
  )
}

const stop = (event: React.PointerEvent) => event.stopPropagation()

/** "3h", "2d", "Nov 4": when the task last changed, as Linear's rows end. */
function RowAge({ iso }: { iso: string }) {
  const now = useNow(60_000)
  const date = new Date(iso)
  const minutes = Math.max(0, (now - date.getTime()) / 60_000)
  const text =
    minutes < 1 ? 'now' : minutes < 60 ? `${Math.round(minutes)}m` : minutes < 60 * 24 ? `${Math.round(minutes / 60)}h` : minutes < 60 * 24 * 7 ? `${Math.round(minutes / 60 / 24)}d` : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
  return (
    <time className="task-row__age" dateTime={iso} title={`Updated ${date.toLocaleString()}`}>
      {text}
    </time>
  )
}

/** What the agent is doing, in one line: the same story as the card's foot. */
function RowActivityCell({ task, project, movingTo, focused }: { task: Task; project: Project; movingTo?: Status; focused: boolean }) {
  // Only a working row's line moves by the second (its subagents come and go).
  const now = useNow(task.agent.state === 'running' ? 1000 : 60_000)
  const waiting = useWaiting(task)
  const question = openQuestionOf(task, project)
  const activity = rowActivity(task, {
    category: statusById(project, task.statusId)?.category,
    movingTo: movingTo?.name,
    question: question && { text: question.prompt || question.text, answers: question.options.length },
    blockedBy: waiting?.keys,
    phase: phaseOf(task),
    now,
  })
  if (activity.kind === 'none') return <span className="task-row__activity" />
  return (
    <span className="task-row__activity" data-kind={activity.kind} role={activity.kind === 'working' ? 'status' : undefined}>
      <ActivityContent activity={activity} task={task} focused={focused} />
    </span>
  )
}

function ActivityContent({ activity, task, focused }: { activity: Exclude<RowActivity, { kind: 'none' }>; task: Task; focused: boolean }) {
  switch (activity.kind) {
    case 'moving':
      return (
        <>
          <ArrowRight size={12} />
          <span className="task-row__activity-text">{activity.text}</span>
        </>
      )
    case 'question':
      return (
        <>
          <span className="task-row__asking" aria-hidden />
          <span className="task-row__activity-text">{activity.text}</span>
          {/* 1–9 answer the focused row's question, as on its card. */}
          {focused && activity.answers > 0 && <span className="task-row__hint">{activity.answers === 1 ? '1' : `1–${Math.min(activity.answers, 9)}`}</span>}
        </>
      )
    case 'ready':
      return <ReadyContent task={task} text={activity.text} />
    case 'blocked':
      return (
        <>
          <Ban size={12} />
          <span className="task-row__activity-text">{activity.text}</span>
        </>
      )
    case 'queued':
      return <span className="task-row__pill">{activity.text}</span>
    case 'working':
      return (
        <>
          <PulseDot />
          <span className="task-row__phase">{activity.phase === 'plan' ? 'Plan' : activity.phase === 'build' ? 'Build' : 'Verify'}</span>
          <span className="task-row__activity-text">
            <Morph>{activity.text}</Morph>
          </span>
          {activity.helpers > 0 && <span className="task-row__helpers" title={`${activity.helpers} subagent${activity.helpers > 1 ? 's' : ''} working`}>+{activity.helpers}</span>}
        </>
      )
    case 'failed':
      return (
        <>
          <AlertCircle size={12} />
          <span className="task-row__activity-text">{activity.text}</span>
        </>
      )
  }
}

function ReadyContent({ task, text }: { task: Task; text: string }) {
  const results = useReviewResults(task, { pr: false })
  return (
    <>
      <span className="task-row__activity-text">{text}</span>
      <ResultIcons items={results} className="task-row__results" />
    </>
  )
}

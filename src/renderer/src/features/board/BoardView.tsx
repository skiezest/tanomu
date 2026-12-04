import { useEffect, useMemo, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { motion } from 'motion/react'
import { DndContext, DragOverlay, MeasuringStrategy } from '@dnd-kit/core'
import { Columns3, LayoutGrid, List, Plus, SlidersHorizontal } from '@/ds/icons'
import type { ID, Priority, Project, Task, TaskLayout } from '@shared/types'
import { Button, EmptyState, IconButton, IslandHeader, Menu, Popover, Segmented, Switch, Tooltip } from '@/ds'
import { useActiveProject, useScop } from '@/state/store'
import { BoardColumn } from './BoardColumn'
import { ProcessColumns } from './ProcessColumns'
import { DeleteStepDialog } from './StepEditor'
import { closeStepEditor } from './steps'
import { DropOverlay } from './Attachments'
import { TASK_LAYOUT_BINDING, openCreateTask, setTaskLayout, useBoard } from './boardStore'
import { layoutOf, listOrder } from './listView'
import { TaskList, TaskRowBody } from './TaskList'
import { useFileDrop } from './useAttachFiles'
import { TaskCardBody } from './TaskCard'
import { labelItems, ownerOf, priorityItems, statusItems, toggleId } from './taskMeta'
import { dropAnimation, rowDropAnimation, useBoardDnd } from './useBoardDnd'
import { moveByHand, useSettledColumns } from './useSettledColumns'
import { cardElement, useBoardKeys, type CardMenu } from './useBoardKeys'
import { useScrollCover } from './useScrollCover'
import './BoardView.css'

/** Measure droppables continuously: cards animate with layout transitions while dragging. */
const measuring = { droppable: { strategy: MeasuringStrategy.Always } }

export function BoardView() {
  const project = useActiveProject()
  const allTasks = useScop((s) => s.tasks)
  const { showCanceled, showLabels } = useBoard(useShallow((s) => ({ showCanceled: s.showCanceled, showLabels: s.showLabels })))

  const tasks = useMemo(() => allTasks.filter((t) => t.projectId === project.id), [allTasks, project.id])
  const tasksById = useMemo(() => new Map(tasks.map((t) => [t.id, t])), [tasks])
  const statuses = useMemo(
    () => project.statuses.filter((s) => showCanceled || s.category !== 'canceled'),
    [project.statuses, showCanceled],
  )
  const { columns, pending } = useSettledColumns(tasks, statuses)

  const layout = layoutOf(project)
  const statusIds = useMemo(() => statuses.map((s) => s.id), [statuses])
  const dnd = useBoardDnd(columns, tasksById)
  const scroll = useRef<HTMLDivElement>(null)
  useScrollCover(scroll, measureHeaderCover)
  const menu = useCardMenu()
  // With no columns to aim at yet, files dropped anywhere on the empty board start the first task.
  const emptyDrop = useFileDrop((files) => openCreateTask(undefined, files))
  // The list is one column for the keyboard: j/k and ↑/↓ run through every open group, top to bottom.
  useBoardKeys(
    layout === 'list'
      ? [listOrder(dnd.columns, statusIds, project.collapsedGroups)]
      : statuses.map((s) => dnd.columns[s.id] ?? []),
    menu.open,
  )
  // The fold commands (⌥←, ⌥→) act on what the list shows, held rows included.
  useEffect(() => {
    useBoard.setState({ list: layout === 'list' ? { columns: dnd.columns, statusIds } : undefined })
  }, [layout, dnd.columns, statusIds])
  useEffect(() => () => useBoard.setState({ list: undefined }), [])
  // A step editor belongs to the board it was opened on.
  useEffect(() => closeStepEditor, [project.id])

  return (
    <>
      <IslandHeader
        title="Board"
        actions={
          <>
            <LayoutSwitch layout={layout} />
            <ViewOptions />
            <Tooltip label="New task" shortcut="c">
              <Button variant="primary" size="sm" icon={<Plus />} onClick={() => openCreateTask()}>
                New task
              </Button>
            </Tooltip>
          </>
        }
      />
      <ProcessColumns project={project} />
      {tasks.length === 0 ? (
        <div className="board-empty" {...emptyDrop.handlers}>
        {/* New task is the header's button (C); the empty board doesn't repeat it. */}
        <EmptyState icon={<LayoutGrid />} title="No tasks yet">
          Tell the Delegate (⌘J) what needs doing, or press C to write a task yourself.
        </EmptyState>
          <DropOverlay visible={emptyDrop.dragging} label="Drop to start a task with these files" />
        </div>
      ) : (
        <DndContext {...dnd.context} measuring={measuring}>
          {/* layoutScroll: cards glide correctly even when the board is scrolled. */}
          <motion.div ref={scroll} className="board-scroll" layoutScroll data-layout={layout} data-dragging={dnd.activeTask ? true : undefined}>
            {layout === 'list' ? (
              <TaskList
                project={project}
                statuses={statuses}
                columns={dnd.columns}
                tasksById={tasksById}
                showLabels={showLabels}
                pending={pending}
                receiving={dnd.receivingColumn}
                dragging={dnd.activeTask?.id}
                openMenu={menu.open}
              />
            ) : (
              <div className="board-columns">
                {statuses.map((status, i) => (
                  <BoardColumn
                    key={status.id}
                    status={status}
                    project={project}
                    tasks={(dnd.columns[status.id] ?? []).map((id) => tasksById.get(id)!).filter(Boolean)}
                    showLabels={showLabels}
                    receiving={dnd.receivingColumn === status.id}
                    sameOwnerAsPrevious={i > 0 && ownerOf(statuses[i - 1].category) === ownerOf(status.category)}
                    pending={pending}
                  />
                ))}
              </div>
            )}
          </motion.div>
          <DragOverlay dropAnimation={layout === 'list' ? rowDropAnimation : dropAnimation}>
            {dnd.activeTask &&
              (layout === 'list' ? (
                <TaskRowBody task={dnd.activeTask} project={project} showLabels={showLabels} lifted />
              ) : (
                <TaskCardBody task={dnd.activeTask} project={project} showLabels={showLabels} lifted />
              ))}
          </DragOverlay>
        </DndContext>
      )}
      <CardMenuPicker menu={menu} project={project} task={menu.taskId ? tasksById.get(menu.taskId) : undefined} />
      <DeleteStepDialog />
    </>
  )
}

/* ───────── Keyboard pickers on the focused card ───────── */

/** Where the sticky column headers' bottom edge falls inside a column's card list. */
function measureHeaderCover(scroller: HTMLElement): number | undefined {
  const header = scroller.querySelector('.board-column__header')
  const cards = scroller.querySelector('.board-column__cards')
  if (!header || !cards) return undefined
  return header.getBoundingClientRect().bottom - cards.getBoundingClientRect().top
}

function useCardMenu() {
  const anchor = useRef<HTMLElement | null>(null)
  // The last menu stays in state after closing, so its exit animation keeps its content.
  const [state, setState] = useState<{ menu: CardMenu; taskId: ID; open: boolean } | null>(null)
  return {
    anchor,
    kind: state?.menu,
    taskId: state?.taskId,
    isOpen: !!state?.open,
    open: (menu: CardMenu, taskId: ID) => {
      anchor.current = cardElement(taskId)
      if (anchor.current) setState({ menu, taskId, open: true })
    },
    close: () => setState((s) => s && { ...s, open: false }),
  }
}

function CardMenuPicker({ menu, project, task }: { menu: ReturnType<typeof useCardMenu>; project: Project; task?: Task }) {
  if (!task) return null
  const { updateTask } = useScop.getState()
  const common = { open: menu.isOpen, onClose: menu.close, anchor: menu.anchor, placement: 'bottom-start' as const }

  switch (menu.kind) {
    case 'status':
      return (
        <Menu {...common} items={statusItems(project)} selected={task.statusId} placeholder="Change status…" onSelect={(id) => moveByHand(task.id, id)} />
      )
    case 'priority':
      return (
        <Menu
          {...common}
          items={priorityItems}
          selected={String(task.priority)}
          placeholder="Set priority…"
          onSelect={(value) => updateTask(task.id, { priority: Number(value) as Priority })}
        />
      )
    default:
      return (
        <Menu
          {...common}
          multiple
          items={labelItems(project)}
          selected={task.labelIds}
          placeholder="Add labels…"
          onSelect={(id) => updateTask(task.id, { labelIds: toggleId(task.labelIds, id) })}
        />
      )
  }
}

/* ───────── Layout ───────── */

/** Board or List, Linear's switch: icons in the header, ⌘B, the palette and View › Show as List. Each project keeps its own. */
function LayoutSwitch({ layout }: { layout: TaskLayout }) {
  return (
    <Segmented
      id="board-layout"
      label="Layout"
      iconsOnly
      value={layout}
      onChange={setTaskLayout}
      options={[
        { value: 'board', label: 'Board', icon: <Columns3 />, tooltip: layout === 'board' ? 'Board' : 'Show as board', shortcut: layout === 'board' ? undefined : TASK_LAYOUT_BINDING },
        { value: 'list', label: 'List', icon: <List />, tooltip: layout === 'list' ? 'List' : 'Show as list', shortcut: layout === 'list' ? undefined : TASK_LAYOUT_BINDING },
      ]}
    />
  )
}

/* ───────── View options ───────── */

function ViewOptions() {
  const anchor = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const { showCanceled, showLabels } = useBoard(useShallow((s) => ({ showCanceled: s.showCanceled, showLabels: s.showLabels })))
  return (
    <>
      <IconButton ref={anchor} size="sm" icon={<SlidersHorizontal />} label="View options" active={open} onClick={() => setOpen(!open)} />
      <Popover open={open} onClose={() => setOpen(false)} anchor={anchor} placement="bottom-end">
        <div className="board-options">
          <label className="board-options__row">
            Show canceled
            <Switch checked={showCanceled} label="Show canceled" onChange={(value) => useBoard.setState({ showCanceled: value })} />
          </label>
          <label className="board-options__row">
            Show labels
            <Switch checked={showLabels} label="Show labels" onChange={(value) => useBoard.setState({ showLabels: value })} />
          </label>
        </div>
      </Popover>
    </>
  )
}

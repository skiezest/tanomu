import { useCallback, useRef, useState } from 'react'
import {
  PointerSensor,
  closestCenter,
  defaultDropAnimationSideEffects,
  getFirstCollision,
  pointerWithin,
  rectIntersection,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
  type DropAnimation,
  type UniqueIdentifier,
} from '@dnd-kit/core'
import { arrayMove } from '@dnd-kit/sortable'
import type { ID, Task } from '@shared/types'
import { duration, ease } from '@/ds'
import { rankBetween } from '@/state/ids'
import { useScop } from '@/state/store'
import { moveByHand } from './useSettledColumns'

/** Column id → ordered task ids. */
export type Columns = Record<ID, ID[]>

/**
 * Drag and drop across the board's columns. While dragging, a local copy of the
 * columns is reordered live (so the placeholder moves and cards make room with
 * layout animations); the drop commits status and rank to the store once.
 */
export function useBoardDnd(columns: Columns, tasksById: Map<ID, Task>) {
  const [dragColumns, setDragColumns] = useState<Columns | null>(null)
  const [activeId, setActiveId] = useState<ID | null>(null)
  const origin = useRef<ID | null>(null)
  const lastOver = useRef<UniqueIdentifier | null>(null)
  const view = dragColumns ?? columns
  const viewRef = useRef(view)
  viewRef.current = view

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }))

  /** Prefers the card under the pointer; over a column's empty space, the column's nearest card. */
  const collisionDetection: CollisionDetection = useCallback((args) => {
    const lists = viewRef.current
    const pointer = pointerWithin(args)
    const hits = pointer.length ? pointer : rectIntersection(args)
    const card = hits.find((hit) => !(hit.id in lists))
    if (card) {
      lastOver.current = card.id
      return [card]
    }
    const columnId = getFirstCollision(hits, 'id')
    if (columnId != null) {
      const ids = lists[columnId as ID] ?? []
      const nearest = ids.length
        ? closestCenter({ ...args, droppableContainers: args.droppableContainers.filter((c) => ids.includes(c.id as ID)) })[0]
        : undefined
      // Below the last card of a column, drop at its end rather than snapping to a card.
      const target = nearest && isPointerAbove(args.pointerCoordinates?.y, nearest.data?.droppableContainer?.rect.current) ? nearest.id : columnId
      lastOver.current = target
      return [{ id: target }]
    }
    return lastOver.current != null ? [{ id: lastOver.current }] : []
  }, [])

  const containerOf = (id: UniqueIdentifier, lists: Columns): ID | undefined =>
    (id as ID) in lists ? (id as ID) : Object.keys(lists).find((key) => lists[key].includes(id as ID))

  const onDragStart = ({ active }: DragStartEvent) => {
    setActiveId(active.id as ID)
    setDragColumns(columns)
    origin.current = containerOf(active.id, columns) ?? null
    useScop.getState().setUi({ focusedTaskId: active.id as ID })
  }

  const onDragOver = ({ active, over }: DragOverEvent) => {
    if (!over || over.id === active.id) return
    setDragColumns((lists) => {
      if (!lists) return lists
      const from = containerOf(active.id, lists)
      const to = containerOf(over.id, lists)
      if (!from || !to) return lists
      const overIsColumn = over.id === to
      if (from === to) {
        if (overIsColumn) return lists
        const ids = lists[from]
        return { ...lists, [from]: arrayMove(ids, ids.indexOf(active.id as ID), ids.indexOf(over.id as ID)) }
      }
      const target = lists[to]
      const translated = active.rect.current.translated
      const below = translated && translated.top > over.rect.top + over.rect.height / 2
      const index = overIsColumn ? target.length : target.indexOf(over.id as ID) + (below ? 1 : 0)
      return {
        ...lists,
        [from]: lists[from].filter((id) => id !== active.id),
        [to]: [...target.slice(0, index), active.id as ID, ...target.slice(index)],
      }
    })
  }

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    const lists = viewRef.current
    const taskId = active.id as ID
    const statusId = containerOf(taskId, lists)
    reset()
    if (!over || !statusId) return

    const ids = lists[statusId]
    const index = ids.indexOf(taskId)
    const before = tasksById.get(ids[index - 1])?.rank
    const after = tasksById.get(ids[index + 1])?.rank
    const task = tasksById.get(taskId)
    if (!task) return

    if (task.statusId !== statusId) moveByHand(taskId, statusId)
    const { updateTask } = useScop.getState()
    const unchanged = (before === undefined || before < task.rank) && (after === undefined || task.rank < after)
    if (!unchanged) updateTask(taskId, { rank: rankBetween(before, after) })
  }

  const reset = () => {
    setActiveId(null)
    setDragColumns(null)
    origin.current = null
    lastOver.current = null
  }

  const activeColumn = activeId ? containerOf(activeId, view) : undefined

  return {
    columns: view,
    activeTask: activeId ? tasksById.get(activeId) : undefined,
    /** The column the dragged card hovers, when it is not the one it came from. */
    receivingColumn: activeColumn && activeColumn !== origin.current ? activeColumn : undefined,
    context: { sensors, collisionDetection, onDragStart, onDragOver, onDragEnd, onDragCancel: reset },
  }
}

const isPointerAbove = (y: number | undefined, rect: { top: number; height: number } | null | undefined) =>
  y === undefined || !rect || y < rect.top + rect.height

/** The lifted card settles into its slot, straightening as it lands. */
export const dropAnimation: DropAnimation = {
  duration: 220,
  easing: `cubic-bezier(${ease.out.join(',')})`,
  sideEffects: (params) => {
    const cleanup = defaultDropAnimationSideEffects({ styles: { active: { opacity: '0' } } })(params)
    const card = params.dragOverlay.node.querySelector<HTMLElement>('.task-card')
    card?.animate([{}, { transform: 'none', boxShadow: 'var(--shadow-sm)' }], { duration: 220, easing: 'ease-out', fill: 'forwards' })
    return cleanup
  },
}

/** A lifted row settles into its place in the list. */
export const rowDropAnimation: DropAnimation = {
  duration: duration.fast * 1000,
  easing: `cubic-bezier(${ease.out.join(',')})`,
  sideEffects: defaultDropAnimationSideEffects({ styles: { active: { opacity: '0' } } }),
}

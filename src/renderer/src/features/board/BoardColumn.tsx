import { memo, useEffect, useRef } from 'react'
import { useDroppable } from '@dnd-kit/core'
import { SortableContext, type SortingStrategy } from '@dnd-kit/sortable'
import { AnimatePresence, motion } from 'motion/react'
import { ListChecks, Paperclip, Plus } from '@/ds/icons'
import { hasInstructions } from '@shared/columns'
import type { ID, Project, Status, Task } from '@shared/types'
import { IconButton, Morph, StatusIcon, Tooltip, spring } from '@/ds'
import { openCreateTask, useBoard } from './boardStore'
import { StepEditor } from './StepEditor'
import { closeStepEditor, openStepEditor } from './steps'
import { TaskCard } from './TaskCard'
import { ownerOf } from './taskMeta'
import { useFileDrop } from './useAttachFiles'
import './BoardColumn.css'

/**
 * Cards never shift with transforms while dragging: the board reorders its lists
 * live and motion's layout animation moves the cards, so drags and agent moves
 * share one animation system.
 */
const noShift: SortingStrategy = () => null

interface BoardColumnProps {
  status: Status
  project: Project
  tasks: Task[]
  showLabels: boolean
  /** The dragged card is hovering here, coming from another column. */
  receiving: boolean
  /** The column before it has the same owner, so the owner label is not repeated. */
  sameOwnerAsPrevious: boolean
  /** Cards held here on their way to another column: task id → destination status id. */
  pending: Map<ID, ID>
}

export const BoardColumn = memo(function BoardColumn({ status, project, tasks, showLabels, receiving, sameOwnerAsPrevious, pending }: BoardColumnProps) {
  const { setNodeRef } = useDroppable({ id: status.id })
  // Files dropped on a column (not on one of its cards) start a new task there.
  const drop = useFileDrop((files) => openCreateTask(status.id, files))
  const statusOf = (id: ID | undefined) => project.statuses.find((s) => s.id === id)
  const header = useRef<HTMLElement>(null)
  const editing = useBoard((s) => s.editingColumn?.id === status.id)
  const place = project.statuses.indexOf(status)
  // A column being edited stays in view: a step just added, or moved past the board's edge.
  useEffect(() => {
    if (!editing) return
    const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches
    header.current?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: smooth ? 'smooth' : 'auto' })
  }, [editing, place])
  return (
    <section className="board-column" data-category={status.category} data-receiving={receiving || drop.dragging || undefined} {...drop.handlers} data-empty={(tasks.length === 0 && !receiving) || undefined} aria-label={status.name}>
      <div className="board-column__owner" data-continues={sameOwnerAsPrevious || undefined}>
        {!sameOwnerAsPrevious && <span>{ownerOf(status.category)}</span>}
      </div>
      <header ref={header} className="board-column__header" data-editing={editing || undefined}>
        {/* The column's name opens its step editor: name, instructions and its place in the process. */}
        <button
          type="button"
          className="board-column__title"
          aria-label={`Edit ${status.name}`}
          aria-haspopup="dialog"
          aria-expanded={editing}
          onClick={() => (editing ? closeStepEditor() : openStepEditor(status.id))}
        >
          <StatusIcon category={status.category} color={status.color} />
          <span className="board-column__name">{status.name}</span>
          <span className="board-column__count">
            <Morph>{String(tasks.length)}</Morph>
          </span>
          {hasInstructions(status) && <ColumnHint instructions={status.instructions!} editing={editing} />}
        </button>
        <IconButton
          className="board-column__add"
          size="sm"
          icon={<Plus />}
          label={`New task in ${status.name}`}
          onClick={() => openCreateTask(status.id)}
        />
      </header>
      <StepEditor project={project} status={status} anchor={header} />
      <SortableContext id={status.id} items={tasks.map((t) => t.id)} strategy={noShift}>
        <div ref={setNodeRef} className="board-column__cards">
          <AnimatePresence initial={false}>
            {drop.dragging && (
              <motion.div
                className="board-column__file-drop"
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                transition={spring.layout}
              >
                <span>
                  <Paperclip size={13} />
                  New task with these files
                </span>
              </motion.div>
            )}
          </AnimatePresence>
          {tasks.map((task) => (
            <TaskCard key={task.id} task={task} project={project} showLabels={showLabels} movingTo={statusOf(pending.get(task.id))} heldIn={pending.has(task.id) ? status : undefined} />
          ))}
        </div>
      </SortableContext>
    </section>
  )
})

/** A column with instructions says so in its header: the first line, the rest on hover (or in its editor, once open). */
function ColumnHint({ instructions, editing }: { instructions: string; editing: boolean }) {
  const text = instructions.trim()
  const firstLine = text.split('\n')[0].replace(/^[-*\d.)\s]+/, '')
  const oneLine = text.replace(/\s+/g, ' ')
  const hint = (
    <span className="board-column__hint">
      <ListChecks size={12} />
      <span className="board-column__hint-text">{firstLine}</span>
    </span>
  )
  if (editing) return hint
  return <Tooltip label={oneLine.length > 120 ? `${oneLine.slice(0, 120)}…` : oneLine}>{hint}</Tooltip>
}

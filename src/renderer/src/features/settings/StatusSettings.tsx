import { useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { DndContext, DragOverlay, MeasuringStrategy, PointerSensor, closestCenter, useSensor, useSensors, type DragOverEvent } from '@dnd-kit/core'
import { SortableContext, arrayMove, useSortable, type SortingStrategy } from '@dnd-kit/sortable'
import { ArrowDown, ArrowUp, GripVertical, ListChecks, Plus, Trash2 } from '@/ds/icons'
import { hasInstructions } from '@shared/columns'
import { fallbackColumn, freshName, insertStep } from '@shared/steps'
import type { AccentName, ID, Status, StatusCategory } from '@shared/types'
import { ACCENTS } from '@shared/types'
import { Button, IconButton, Input, Menu, StatusIcon, TextArea, spring } from '@/ds'
import { useActiveProject, useScop } from '@/state/store'
import { newId } from '@/state/ids'
import { RescanProcess } from '@/features/board/ProcessColumns'
import { DeleteStepDialog } from '@/features/board/StepEditor'
import { confirmDeleteStep } from '@/features/board/steps'
import { isDemo } from '@/features/demo'
import { Group, Page, Row } from './SettingsView'
import './StatusSettings.css'

const categories: { value: StatusCategory; label: string }[] = [
  { value: 'backlog', label: 'Not started' },
  // Legacy: offered only to a column that still has it.
  { value: 'todo', label: 'Up next' },
  { value: 'active', label: 'Agent working' },
  { value: 'input', label: 'Needs you' },
  { value: 'review', label: 'Review' },
  { value: 'done', label: 'Completed' },
  { value: 'canceled', label: 'Canceled' },
]
const colors: readonly AccentName[] = ACCENTS

/** As on the board: the list reorders live under the drag and motion's layout animation moves the rows. */
const noShift: SortingStrategy = () => null
const measuring = { droppable: { strategy: MeasuringStrategy.Always } }

/**
 * Columns are yours to rename, recolor and reorder. Each belongs to a category,
 * which is what agents move tasks between, so renaming never confuses them.
 */
export function StatusSettings() {
  const project = useActiveProject()
  const { addStatus, reorderStatuses, updateProject } = useScop()
  const ids = project.statuses.map((s) => s.id)
  const [editing, setEditing] = useState<ID | null>(null)
  const [dragging, setDragging] = useState<ID | null>(null)
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }))
  const lifted = project.statuses.find((s) => s.id === dragging)

  /** The order follows the drag as it passes each row, so the board's columns are already right at the drop. */
  const onDragOver = ({ active, over }: DragOverEvent) => {
    if (!over || over.id === active.id) return
    const order = useScop.getState().projects.find((p) => p.id === project.id)!.statuses.map((s) => s.id)
    const from = order.indexOf(active.id as ID)
    const to = order.indexOf(over.id as ID)
    if (from >= 0 && to >= 0) reorderStatuses(project.id, arrayMove(order, from, to))
  }

  /** A new agent column right after the last one (before Needs you and Review), with its instructions open, as on the board. */
  const addCheckpoint = () => {
    const step: Status = { id: newId(), name: freshName(project.statuses), category: 'active', color: 'yellow', instructions: '' }
    updateProject(project.id, { statuses: insertStep(project.statuses, step) })
    setEditing(step.id)
  }

  const move = (index: number, by: number) => {
    const next = [...ids]
    const [id] = next.splice(index, 1)
    next.splice(index + by, 0, id)
    reorderStatuses(project.id, next)
  }

  return (
    <Page title="Board statuses" lede="Columns say whose move it is. Agents go by category, so rename and recolor freely. An agent column with instructions is a required step.">
      <Group title="Columns">
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          measuring={measuring}
          onDragStart={({ active }) => setDragging(active.id as ID)}
          onDragOver={onDragOver}
          onDragEnd={() => setDragging(null)}
          onDragCancel={() => setDragging(null)}
        >
          <SortableContext items={ids} strategy={noShift}>
            {project.statuses.map((status, index) => (
              <SortableStatus key={status.id} status={status}>
                {(grip) => (
                  <>
                    <div className="statuses__row">
                      {grip}
                      <StatusRow status={status} editing={editing === status.id} onEditInstructions={() => setEditing(editing === status.id ? null : status.id)} />
                      <div className="statuses__actions">
                        <IconButton size="sm" label="Move up" icon={<ArrowUp />} disabled={index === 0} onClick={() => move(index, -1)} />
                        <IconButton size="sm" label="Move down" icon={<ArrowDown />} disabled={index === ids.length - 1} onClick={() => move(index, 1)} />
                        <DeleteStatus status={status} />
                      </div>
                    </div>
                    <AnimatePresence initial={false}>
                      {editing === status.id && <InstructionsEditor status={status} onDone={() => setEditing(null)} />}
                    </AnimatePresence>
                  </>
                )}
              </SortableStatus>
            ))}
          </SortableContext>
          <DragOverlay dropAnimation={{ duration: 180, easing: 'ease-out' }}>
            {lifted && (
              <div className="statuses__row statuses__row--lifted">
                <span className="statuses__grip">
                  <GripVertical />
                </span>
                <span className="statuses__lifted-icon">
                  <StatusIcon category={lifted.category} color={lifted.color} />
                </span>
                <span className="statuses__name">{lifted.name}</span>
              </div>
            )}
          </DragOverlay>
        </DndContext>
        <div className="statuses__add">
          <Button icon={<Plus />} onClick={() => addStatus(project.id, { name: 'New status', category: 'backlog', color: 'gray' })}>
            Add status
          </Button>
          <Button icon={<ListChecks />} onClick={addCheckpoint}>
            Add agent step
          </Button>
        </div>
      </Group>
      {project.repoPath && !isDemo && (
        <Group title="Process">
          <Row label="Steps from the codebase" hint="Find steps in its skills and AGENTS.md that the board doesn’t have yet.">
            <RescanProcess project={project} />
          </Row>
        </Group>
      )}
      <DeleteStepDialog />
    </Page>
  )
}

/** A row you can pick up by its grip. The row it leaves behind stays in the list, dimmed, as the drop slot. */
function SortableStatus({ status, children }: { status: Status; children: (grip: React.ReactNode) => React.ReactNode }) {
  const { setNodeRef, setActivatorNodeRef, attributes, listeners, isDragging } = useSortable({ id: status.id })
  return (
    <motion.div ref={setNodeRef} layout transition={spring.layout} className="statuses__item" data-dragging={isDragging || undefined}>
      {children(
        <button ref={setActivatorNodeRef} type="button" className="statuses__grip" aria-label={`Reorder ${status.name}`} {...attributes} {...listeners}>
          <GripVertical />
        </button>,
      )}
    </motion.div>
  )
}

function StatusRow({ status, editing, onEditInstructions }: { status: Status; editing: boolean; onEditInstructions: () => void }) {
  const project = useActiveProject()
  const updateStatus = useScop((s) => s.updateStatus)
  const colorAnchor = useRef<HTMLButtonElement>(null)
  const categoryAnchor = useRef<HTMLButtonElement>(null)
  const [menu, setMenu] = useState<'color' | 'category' | null>(null)
  const update = (patch: Partial<Status>) => updateStatus(project.id, status.id, patch)

  return (
    <>
      <IconButton ref={colorAnchor} size="sm" label="Color" icon={<StatusIcon category={status.category} color={status.color} />} onClick={() => setMenu('color')} />
      <Input bare data-keeps-text className="statuses__name" value={status.name} onChange={(e) => update({ name: e.target.value })} />
      <IconButton
        size="sm"
        className="statuses__instructions-toggle"
        data-set={hasInstructions(status) || undefined}
        data-open={editing || undefined}
        label={hasInstructions(status) ? 'Edit instructions' : 'Add instructions'}
        icon={<ListChecks />}
        onClick={onEditInstructions}
      />
      <Button ref={categoryAnchor} size="sm" className="statuses__category" onClick={() => setMenu('category')}>
        {categories.find((c) => c.value === status.category)?.label}
      </Button>
      <Menu
        open={menu === 'color'}
        onClose={() => setMenu(null)}
        anchor={colorAnchor}
        items={colors.map((color) => ({ value: color, label: color, icon: <StatusIcon category={status.category} color={color} /> }))}
        selected={status.color}
        onSelect={(color) => update({ color })}
      />
      <Menu
        open={menu === 'category'}
        onClose={() => setMenu(null)}
        anchor={categoryAnchor}
        placement="bottom-end"
        items={categories.filter((c) => c.value !== 'todo' || status.category === 'todo').map((c) => ({ ...c, icon: <StatusIcon category={c.value} color={status.color} /> }))}
        selected={status.category}
        onSelect={(category) => update({ category })}
      />
    </>
  )
}

/**
 * What the agent must do for a task to pass this column. On an agent column the
 * card stops here on its way to Review until the agent has done it.
 */
function InstructionsEditor({ status, onDone }: { status: Status; onDone: () => void }) {
  const project = useActiveProject()
  const updateStatus = useScop((s) => s.updateStatus)
  const agentColumn = status.category === 'active'
  return (
    <motion.div
      className="statuses__instructions"
      initial={{ height: 0, opacity: 0 }}
      animate={{ height: 'auto', opacity: 1 }}
      exit={{ height: 0, opacity: 0 }}
      transition={spring.layout}
    >
      <div className="statuses__instructions-body">
        <TextArea
          data-keeps-text
          autoFocus
          rows={3}
          value={status.instructions ?? ''}
          placeholder={'What must be true before a task leaves this column? For example:\n- Build the app and run every unit test\n- Screenshot each changed screen in light and dark mode'}
          onChange={(e) => updateStatus(project.id, status.id, { instructions: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Escape' || (e.key === 'Enter' && e.metaKey)) {
              e.preventDefault()
              onDone()
            }
          }}
        />
        <p className="statuses__instructions-note">
          {agentColumn
            ? 'When an agent finishes, the task stops here first. The agent works through these, fixing what fails, and the task moves on only once they all hold. Dragging a task here starts the agent on them.'
            : 'Instructions only take effect on agent columns. Set this column’s category to Agent working to make it a step agents must pass.'}
        </p>
      </div>
    </motion.div>
  )
}

/** Asks first, as on the board (DeleteStepDialog), saying where the column's tasks go. */
function DeleteStatus({ status }: { status: Status }) {
  const project = useActiveProject()
  const fallback = fallbackColumn(project.statuses, status.id)
  if (!fallback) return null
  return <IconButton size="sm" label={`Delete, moving its tasks to ${fallback.name}`} icon={<Trash2 />} onClick={() => confirmDeleteStep(status.id)} />
}

import { useEffect, useRef, type RefObject } from 'react'
import { ArrowLeft, ArrowRight, Plus, Trash2 } from '@/ds/icons'
import { isCheckpoint } from '@shared/columns'
import { fallbackColumn } from '@shared/steps'
import type { Project, Status } from '@shared/types'
import { Button, Dialog, DialogBody, DialogFooter, DialogHeader, IconButton, Input, Popover, StatusIcon, TextArea, Tooltip } from '@/ds'
import { useActiveProject, useScop } from '@/state/store'
import { useBoard } from './boardStore'
import {
  ADD_STEP_BINDING,
  DELETE_STEP_BINDING,
  MOVE_STEP_LEFT_BINDING,
  MOVE_STEP_RIGHT_BINDING,
  addStep,
  closeStepEditor,
  confirmDeleteStep,
  deleteStep,
  moveStep,
  stepShortcut,
} from './steps'
import './StepEditor.css'

/**
 * A column's step editor, under its header on the board: its name and the
 * instructions its agent follows, saved as you type, with the column's place in
 * the process (move, add a step after it, delete) in its footer.
 */
export function StepEditor({ project, status, anchor }: { project: Project; status: Status; anchor: RefObject<HTMLElement | null> }) {
  const open = useBoard((s) => s.editingColumn?.id === status.id)
  return (
    <Popover open={open} onClose={closeStepEditor} anchor={anchor} placement="bottom-start" className="step-editor" follow>
      <StepForm project={project} status={status} />
    </Popover>
  )
}

function StepForm({ project, status }: { project: Project; status: Status }) {
  const updateStatus = useScop((s) => s.updateStatus)
  const update = (patch: Partial<Status>) => updateStatus(project.id, status.id, patch)
  const nameField = useRef<HTMLInputElement>(null)
  const instructionsField = useRef<HTMLTextAreaElement>(null)

  // Focus lands in the name once, on opening (selected when the step is new), never again while the editor closes.
  useEffect(() => {
    const field = nameField.current
    field?.focus()
    if (useBoard.getState().editingColumn?.added) field?.select()
  }, [])

  // A name cleared and left blank gets its old one back when the editor closes.
  const initialName = useRef(status.name)
  useEffect(
    () => () => {
      const now = useScop.getState().projects.find((p) => p.id === project.id)?.statuses.find((s) => s.id === status.id)
      if (now && !now.name.trim()) updateStatus(project.id, status.id, { name: initialName.current.trim() || 'Untitled step' })
    },
    [project.id, status.id, updateStatus],
  )

  const index = project.statuses.findIndex((s) => s.id === status.id)
  const steps = project.statuses.filter(isCheckpoint)
  const step = steps.findIndex((s) => s.id === status.id)
  const agentColumn = status.category === 'active'
  const canDelete = !!fallbackColumn(project.statuses, status.id)

  /** ⌘↵ closes from anywhere; ↵ in the name goes on to the instructions, or closes when there are none to write. */
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
    if (event.metaKey || event.ctrlKey) {
      event.preventDefault()
      closeStepEditor()
    } else if (event.target === nameField.current) {
      event.preventDefault()
      const field = instructionsField.current
      if (!field) return closeStepEditor()
      field.focus()
      field.setSelectionRange(field.value.length, field.value.length)
    }
  }

  return (
    <div className="step-editor__form" onKeyDown={onKeyDown}>
      <div className="step-editor__head">
        <StatusIcon category={status.category} color={status.color} />
        <Input
          ref={nameField}
          bare
          className="step-editor__name"
          data-keeps-text
          aria-label="Name"
          placeholder="Name this step"
          value={status.name}
          maxLength={40}
          onChange={(e) => update({ name: e.target.value })}
        />
        {step >= 0 && (
          <span className="step-editor__position">
            Step {step + 1} of {steps.length}
          </span>
        )}
      </div>
      {agentColumn ? (
        <div className="step-editor__body">
          <TextArea
            ref={instructionsField}
            bare
            className="step-editor__instructions"
            data-keeps-text
            aria-label="Instructions"
            rows={4}
            value={status.instructions ?? ''}
            placeholder={'What must be true before a task leaves this step?\n- Run the unit tests and fix what fails\n- Screenshot each changed screen in light and dark'}
            onChange={(e) => update({ instructions: e.target.value })}
          />
          <p className="step-editor__note">
            {status.instructions?.trim()
              ? 'Every task stops here on its way to Review until its agent has done these. Saved as you type.'
              : 'Give it instructions to make it a step: every task stops here on its way to Review until its agent has done them.'}
          </p>
        </div>
      ) : (
        <p className="step-editor__note step-editor__note--bare">Agents don’t work in this column, so it takes no instructions. Add a step to give them one.</p>
      )}
      <div className="step-editor__footer">
        <Tooltip label="Move left" shortcut={stepShortcut('step.moveLeft', MOVE_STEP_LEFT_BINDING)}>
          <IconButton size="sm" label="Move left" icon={<ArrowLeft />} disabled={index <= 0} onClick={() => moveStep(status.id, -1)} />
        </Tooltip>
        <Tooltip label="Move right" shortcut={stepShortcut('step.moveRight', MOVE_STEP_RIGHT_BINDING)}>
          <IconButton size="sm" label="Move right" icon={<ArrowRight />} disabled={index === project.statuses.length - 1} onClick={() => moveStep(status.id, 1)} />
        </Tooltip>
        <span className="step-editor__divider" aria-hidden />
        <Tooltip label={agentColumn ? 'Add a step after this one' : 'Add a step after the last agent column'} shortcut={stepShortcut('step.add', ADD_STEP_BINDING)}>
          <Button size="sm" icon={<Plus />} onClick={() => addStep(status.id)}>
            Add step
          </Button>
        </Tooltip>
        {canDelete && (
          <Tooltip label="Delete…" shortcut={stepShortcut('step.delete', DELETE_STEP_BINDING)}>
            <IconButton size="sm" className="step-editor__delete" label={`Delete ${status.name}`} icon={<Trash2 />} onClick={() => confirmDeleteStep(status.id)} />
          </Tooltip>
        )}
      </div>
    </div>
  )
}

/** Asks before a column goes, saying where its tasks will go. */
export function DeleteStepDialog() {
  const project = useActiveProject()
  const id = useBoard((s) => s.deletingColumnId)
  const tasks = useScop((s) => s.tasks)
  // The dialog keeps showing the last column while it animates out.
  const last = useRef<{ status: Status; kind: 'step' | 'column'; fallback?: Status; count: number }>(undefined)
  const status = project.statuses.find((s) => s.id === id)
  if (status) {
    // Agent columns after the first (Working) are the process's steps.
    const firstAgentColumn = project.statuses.find((s) => s.category === 'active')
    last.current = {
      status,
      kind: status.category === 'active' && status.id !== firstAgentColumn?.id ? 'step' : 'column',
      fallback: fallbackColumn(project.statuses, status.id),
      count: tasks.filter((t) => t.projectId === project.id && t.statusId === status.id).length,
    }
  }
  const shown = last.current
  const kind = shown?.kind ?? 'column'
  const close = () => useBoard.setState({ deletingColumnId: undefined })
  // Leaving the page drops the question rather than asking it again on return.
  useEffect(() => close, [])

  return (
    <Dialog open={!!status} onClose={close} size="sm" label={`Delete ${kind}`}>
      <DialogHeader>Delete {kind}</DialogHeader>
      <DialogBody>
        <p className="step-delete__text">
          Delete <strong>{shown?.status.name}</strong>?{' '}
          {shown?.count
            ? `Its ${shown.count === 1 ? 'task moves' : `${shown.count} tasks move`} to ${shown.fallback?.name}.`
            : shown && isCheckpoint(shown.status)
              ? 'Tasks stop passing it on their way to Review.'
              : 'No tasks are in it.'}
        </p>
      </DialogBody>
      <DialogFooter>
        <Button onClick={close}>Cancel</Button>
        <Button
          variant="danger"
          autoFocus
          onClick={() => {
            if (status) deleteStep(status.id)
            close()
          }}
        >
          Delete
        </Button>
      </DialogFooter>
    </Dialog>
  )
}

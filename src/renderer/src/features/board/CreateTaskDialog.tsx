import { useEffect, useRef, useState } from 'react'
import { BookMarked, ChevronRight, Tag } from '@/ds/icons'
import type { Attachment, ID, Priority, Project, TaskKind } from '@shared/types'
import {
  Badge,
  Button,
  Dialog,
  DialogBody,
  DialogFooter,
  DialogHeader,
  Input,
  PriorityIcon,
  StatusIcon,
  TextArea,
  accent,
  chordFromEvent,
  formatShortcut,
  priorityLabels,
  toast,
} from '@/ds'
import { DictateButton, DictationOverlay, useDictation } from '@/features/dictation'
import { taskKey, useActiveProject, useScop } from '@/state/store'
import { startAgent } from './agentActions'
import { AttachButton, AttachmentStrip, DropOverlay } from './Attachments'
import { closeCreateTask, useBoard } from './boardStore'
import { PropertyPill } from './PropertyPill'
import { defaultStatus, labelItems, mapItems, priorityItems, statusById, statusItems, toggleId } from './taskMeta'
import { useAttachFiles, useFileDrop } from './useAttachFiles'
import './CreateTaskDialog.css'

const createShortcut = formatShortcut('mod+enter').join('')
const startShortcut = formatShortcut('mod+shift+enter').join('')

/**
 * Linear's create-issue modal. Opened by the shell (c), the board's "New task"
 * button, or a column's + button, which preselects that column's status.
 */
export function CreateTaskDialog() {
  const open = useScop((s) => s.createTaskOpen)
  // While a property menu is open, outside clicks and Escape belong to the menu.
  const menuOpen = useRef(false)
  const close = () => {
    if (!menuOpen.current) closeCreateTask()
  }
  return (
    <Dialog open={open} onClose={close} label="New task">
      <CreateTaskForm onMenuOpenChange={(value) => (menuOpen.current = value)} />
    </Dialog>
  )
}

interface Draft {
  title: string
  description: string
  statusId: ID
  priority: Priority
  labelIds: ID[]
  kind: TaskKind
  mapIds: ID[]
  attachments: Attachment[]
}

function initialDraft(project: Project): Draft {
  const preset = useBoard.getState().draftStatusId
  return {
    title: '',
    description: '',
    statusId: preset && statusById(project, preset) ? preset : defaultStatus(project).id,
    priority: 0,
    labelIds: [],
    kind: 'code',
    mapIds: [],
    attachments: [],
  }
}

function CreateTaskForm({ onMenuOpenChange }: { onMenuOpenChange: (open: boolean) => void }) {
  const active = useActiveProject()
  // The draft stays with the project it was opened in: a switch behind the dialog (from the palette) must not give it
  // another project's statuses and labels.
  const [projectId] = useState(active.id)
  const project = useScop((s) => s.projects.find((p) => p.id === projectId)) ?? active
  const [draft, setDraft] = useState(() => initialDraft(project))
  const title = useRef<HTMLInputElement>(null)
  const description = useRef<HTMLTextAreaElement>(null)
  const form = useRef<HTMLDivElement>(null)
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }))
  const dictation = useDictation(description, draft.description, (value) => set({ description: value }), form)

  const attach = useAttachFiles(project.id)
  const addFiles = async (files: File[]) => {
    const added = await attach(files)
    setDraft((d) => ({ ...d, attachments: [...d.attachments, ...added] }))
  }
  const drop = useFileDrop((files) => void addFiles(files))
  // Opened by dropping files on the board: they come along.
  useEffect(() => {
    const dropped = useBoard.getState().draftFiles
    if (!dropped) return
    useBoard.setState({ draftFiles: undefined })
    void addFiles(dropped)
  }, [])

  const status = statusById(project, draft.statusId)
  const labels = project.labels.filter((l) => draft.labelIds.includes(l.id))
  const maps = project.maps.filter((m) => draft.mapIds.includes(m.id))
  const canCreate = draft.title.trim().length > 0

  const create = (start: boolean) => {
    if (!canCreate) {
      title.current?.focus()
      return
    }
    dictation.cancel()
    const { title: taskTitle, ...fields } = draft
    const task = useScop.getState().addTask(project.id, { ...fields, title: taskTitle.trim(), description: draft.description.trim() })
    toast({ title: `Created ${taskKey(project, task)}`, body: task.title })
    if (start) void startAgent(task.id)
    closeCreateTask()
  }

  const onKeyDown = (event: React.KeyboardEvent) => {
    const chord = chordFromEvent(event.nativeEvent)
    if (chord === 'mod+enter' || chord === 'mod+shift+enter') {
      event.preventDefault()
      event.stopPropagation()
      create(chord === 'mod+shift+enter')
    }
  }

  const menu = { onOpenChange: onMenuOpenChange }

  return (
    <div ref={form} className="board-create" onKeyDown={onKeyDown} {...drop.handlers}>
      <DialogHeader>
        <span className="board-create__project">
          <span className="board-create__swatch" style={{ background: accent(project.color) }} />
          {project.key}
        </span>
        <ChevronRight size={12} className="board-create__sep" />
        <span>New task</span>
      </DialogHeader>
      <DialogBody>
        <Input
          ref={title}
          bare
          autoFocus
          className="board-create__title"
          placeholder="Task title"
          aria-label="Title"
          value={draft.title}
          onChange={(event) => set({ title: event.target.value })}
        />
        <TextArea
          ref={description}
          bare
          className="board-create__description"
          placeholder={dictation.status === 'listening' ? 'Listening…' : 'Add description… what to do, how you’ll know it’s done'}
          aria-label="Description"
          value={draft.description}
          onChange={(event) => set({ description: event.target.value })}
        />
        <DictationOverlay field={description} dictation={dictation} value={draft.description} />
        {draft.attachments.length > 0 && (
          <div className="board-create__attachments">
            <AttachmentStrip
              attachments={draft.attachments}
              size="sm"
              onRemove={(id) => set({ attachments: draft.attachments.filter((a) => a.id !== id) })}
            />
          </div>
        )}
        <div className="board-create__pills">
          <PropertyPill label="Status" items={statusItems(project)} selected={draft.statusId} placeholder="Change status…" onSelect={(statusId) => set({ statusId })} {...menu}>
            {status && <StatusIcon category={status.category} color={status.color} size={13} />}
            {status?.name}
          </PropertyPill>
          <PropertyPill label="Priority" items={priorityItems} selected={String(draft.priority)} placeholder="Set priority…" onSelect={(value) => set({ priority: Number(value) as Priority })} {...menu}>
            <PriorityIcon priority={draft.priority} size={13} />
            {draft.priority === 0 ? 'Priority' : priorityLabels[draft.priority]}
          </PropertyPill>
          <PropertyPill label="Labels" multiple items={labelItems(project)} selected={draft.labelIds} placeholder="Add labels…" onSelect={(id) => setDraft((d) => ({ ...d, labelIds: toggleId(d.labelIds, id) }))} {...menu}>
            {labels.length ? (
              labels.map((label) => (
                <Badge key={label.id} color={label.color} size="sm" variant="plain">
                  {label.name}
                </Badge>
              ))
            ) : (
              <>
                <Tag size={13} />
                Labels
              </>
            )}
          </PropertyPill>
          {project.maps.length > 0 && (
            <PropertyPill label="Context maps" multiple items={mapItems(project)} selected={draft.mapIds} placeholder="Link maps…" onSelect={(id) => setDraft((d) => ({ ...d, mapIds: toggleId(d.mapIds, id) }))} {...menu}>
              <BookMarked size={13} />
              {maps.length === 0 ? 'Context' : maps.length === 1 ? maps[0].name : `${maps.length} maps`}
            </PropertyPill>
          )}
        </div>
      </DialogBody>
      <DialogFooter>
        <div className="board-create__tools">
          <AttachButton onFiles={(files) => void addFiles(files)} />
          <DictateButton dictation={dictation} />
        </div>
        <Button variant="secondary" shortcut={startShortcut} disabled={!canCreate} onClick={() => create(true)}>
          Create & start agent
        </Button>
        <Button variant="primary" shortcut={createShortcut} disabled={!canCreate} onClick={() => create(false)}>
          Create
        </Button>
      </DialogFooter>
      <DropOverlay visible={drop.dragging} />
    </div>
  )
}

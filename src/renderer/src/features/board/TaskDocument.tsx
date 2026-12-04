import { useRef, useState } from 'react'
import type { Project, Task } from '@shared/types'
import { TextArea } from '@/ds'
import { useScop } from '@/state/store'
import { AttachmentStrip } from './Attachments'
import { Markdown } from './Markdown'
import { useAttachFiles } from './useAttachFiles'
import './TaskDocument.css'

/** The editable top of the task page: title, description and attachments, Linear style. */
export function TaskDocument({ task, project }: { task: Task; project: Project }) {
  const update = (patch: Partial<Task>) => useScop.getState().updateTask(task.id, patch)
  const description = useRef<HTMLTextAreaElement>(null)
  const attach = useAttachFiles(project.id)

  const addFiles = async (files: File[]) => {
    const added = await attach(files)
    const latest = useScop.getState().tasks.find((t) => t.id === task.id)
    if (latest && added.length) update({ attachments: [...latest.attachments, ...added] })
  }

  return (
    <div className="task-document">
      <TextArea
        bare
        rows={1}
        className="task-document__title"
        data-keeps-text
        placeholder="Task title"
        aria-label="Title"
        value={task.title}
        onChange={(event) => update({ title: event.target.value.replace(/\n/g, ' ') })}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            description.current?.focus()
          } else if (event.key === 'Escape') {
            event.stopPropagation()
            event.currentTarget.blur()
          }
        }}
      />
      <Description ref={description} value={task.description} onChange={(value) => update({ description: value })} />
      <div className="task-document__attachments">
        <AttachmentStrip
          attachments={task.attachments}
          onAdd={(files) => void addFiles(files)}
          onRemove={(id) => update({ attachments: task.attachments.filter((a) => a.id !== id) })}
        />
      </div>
    </div>
  )
}

interface DescriptionProps {
  ref: React.RefObject<HTMLTextAreaElement | null>
  value: string
  onChange: (value: string) => void
}

/** Markdown source while focused, rendered markdown otherwise. */
function Description({ ref, value, onChange }: DescriptionProps) {
  const [editing, setEditing] = useState(false)
  const showPreview = !editing && value.trim().length > 0

  const edit = (event: React.MouseEvent) => {
    if ((event.target as HTMLElement).closest('a')) return
    setEditing(true)
    requestAnimationFrame(() => {
      const el = ref.current
      if (!el) return
      el.focus()
      el.setSelectionRange(el.value.length, el.value.length)
    })
  }

  return (
    <div className="task-description">
      {showPreview ? (
        <div className="task-description__preview" onClick={edit} role="button" tabIndex={0} onFocus={(event) => event.target === event.currentTarget && setEditing(true)}>
          <Markdown text={value} />
        </div>
      ) : (
        <TextArea
          ref={ref}
          bare
          rows={1}
          autoFocus={editing}
          className="task-description__input"
          data-keeps-text
          placeholder="Add description…"
          aria-label="Description"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onFocus={() => setEditing(true)}
          onBlur={() => setEditing(false)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.stopPropagation()
              event.currentTarget.blur()
            }
          }}
        />
      )}
    </div>
  )
}

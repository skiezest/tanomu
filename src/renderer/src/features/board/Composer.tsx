import { useRef, useState } from 'react'
import type { Attachment, Project, Task } from '@shared/types'
import { SendButton, TextArea, chordFromEvent } from '@/ds'
import { DictateButton, DictationOverlay, useDictation } from '@/features/dictation'
import { runProvider } from '@shared/sessions'
import { ownModelFor } from '@shared/models'
import { useScop } from '@/state/store'
import { ModelPicker } from './ModelPicker'
import { replyToTask } from './agentActions'
import { sendNowToAgent } from './queue'
import { SEND_NOW_BINDING } from './QueuedMessages'
import { AttachButton, AttachmentStrip, DropOverlay } from './Attachments'
import { useDraftState } from './drafts'
import { isAgentBusy } from './taskMeta'
import { useAttachFiles, useFileDrop } from './useAttachFiles'
import './Composer.css'

const NO_FILES: Attachment[] = []

/**
 * Reply box at the foot of the thread. ↵ (or ⌘↵) sends, ⇧↵ adds a line; the agent starts if it never ran.
 * While the agent works, ↵ queues the message for when its turn ends and ⌘⇧↵ sends it now, interrupting.
 * What's half written stays as the task's draft (under `draft`, the task's id by default) while you look elsewhere.
 */
export function Composer({ task, project, onSend, placeholder, draft = task.id }: { task: Task; project: Project; onSend?: (text: string, files: Attachment[]) => void; placeholder?: string; draft?: string }) {
  const [text, setText] = useDraftState(draft, '')
  const [files, setFiles] = useDraftState(`${draft}:files`, NO_FILES)
  const [sent, setSent] = useState(0)
  const input = useRef<HTMLTextAreaElement>(null)
  const attach = useAttachFiles(project.id)
  const busy = isAgentBusy(task)
  // A run paused on a permission takes your message as the answer; any other busy run gets it once its turn ends.
  const queues = busy && !task.agent.permission
  const canSend = text.trim().length > 0 || files.length > 0
  const dictation = useDictation(input, text, setText)

  const addFiles = async (list: File[]) => {
    const added = await attach(list)
    setFiles((current) => [...current, ...added])
  }
  // Files dropped on the reply go with the reply; anywhere else on the page they join the task.
  const drop = useFileDrop((list) => {
    void addFiles(list)
    input.current?.focus()
  })

  const send = () => {
    if (!canSend) return
    dictation.cancel()
    if (onSend) onSend(text.trim(), files)
    else void replyToTask(task.id, text.trim(), files)
    setText('')
    setFiles([])
    setSent((n) => n + 1)
  }

  /** ⌘⇧↵: what's typed goes now, interrupting the agent. False with nothing typed or nothing to interrupt. */
  const sendNow = () => {
    if (!canSend || !queues) return false
    dictation.cancel()
    void sendNowToAgent(task.id, text.trim(), files)
    setText('')
    setFiles([])
    setSent((n) => n + 1)
    return true
  }

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (chordFromEvent(event.nativeEvent) === SEND_NOW_BINDING) {
      // With nothing typed, the keys go on to the app: Send now for the first queued message.
      if (sendNow()) {
        event.preventDefault()
        event.stopPropagation()
      }
      return
    }
    const plainEnter = event.key === 'Enter' && !event.shiftKey && !event.altKey && !event.nativeEvent.isComposing
    if (plainEnter || chordFromEvent(event.nativeEvent) === 'mod+enter') {
      event.preventDefault()
      event.stopPropagation()
      send()
    } else if (event.key === 'Escape') {
      event.stopPropagation()
      input.current?.blur()
    }
  }

  const onPaste = (event: React.ClipboardEvent) => {
    const pasted = Array.from(event.clipboardData.files)
    if (!pasted.length) return
    event.preventDefault()
    void addFiles(pasted)
  }

  return (
    <div className="task-composer">
      <div className="task-composer__box" data-dropping={drop.dragging || undefined} onClick={() => input.current?.focus()} {...drop.handlers}>
        <TextArea
          ref={input}
          bare
          rows={1}
          className="task-composer__input"
          data-keeps-text
          placeholder={dictation.status === 'listening' ? 'Listening…' : queues ? 'Queue a message for when Tanomu finishes…' : (placeholder ?? (task.agent.state === 'idle' ? 'Write to Tanomu to start…' : project.statuses.find((x) => x.id === task.statusId)?.category === 'review' ? 'Ask about the result, or ask for another round…' : 'Reply to Tanomu…'))}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
        />
        <DictationOverlay field={input} dictation={dictation} value={text} />
        <DropOverlay visible={drop.dragging} label="Drop to add to your reply" fill />
        {files.length > 0 && (
          <div className="task-composer__files">
            <AttachmentStrip attachments={files} size="sm" onRemove={(id) => setFiles((list) => list.filter((f) => f.id !== id))} />
          </div>
        )}
        <div className="task-composer__bar" onClick={(event) => event.stopPropagation()}>
          <div className="task-composer__tools">
            <AttachButton onFiles={(list) => void addFiles(list)} />
            <DictateButton dictation={dictation} />
            <TaskModelPicker task={task} />
          </div>
          <SendButton className="task-composer__send" ready={canSend} sent={sent} shortcut="enter" onSend={send} working={queues} queues queueLabel="Queue for when Tanomu finishes" />
        </div>
      </div>
    </div>
  )
}

/** The task's model and effort, for its next turn, in the levels of the CLI that runs it. */
function TaskModelPicker({ task }: { task: Task }) {
  const settings = useScop((s) => s.settings)
  const provider = runProvider(task, settings.provider ?? 'claude', true)
  const update = (patch: Partial<Task>) => useScop.getState().updateTask(task.id, patch)
  return (
    <ModelPicker
      provider={provider}
      fallback={provider === 'codex' ? settings.codexModel : settings.model}
      value={ownModelFor(task.model, provider)}
      subject="this task"
      listens
      onChange={(model) => update({ model })}
      effort={{ value: task.effort, fallback: provider === 'codex' ? settings.codexEffort : settings.effort, onChange: (effort) => update({ effort }) }}
    />
  )
}

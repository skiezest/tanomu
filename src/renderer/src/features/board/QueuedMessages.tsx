import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { create } from 'zustand'
import { queueStatus, type QueuedMessage, type QueueStatus } from '@shared/queue'
import type { ID, Task } from '@shared/types'
import { Avatar, Button, IconButton, TextArea, Tooltip, chordFromEvent, cx, duration, ease } from '@/ds'
import { ArrowUp, Clock, Pencil, Trash2 } from '@/ds/icons'
import { AttachmentStrip } from './Attachments'
import { Markdown } from './Markdown'
import { editQueuedMessage, holdQueue, queueOf, removeQueuedMessage, sendQueuedNow, type QueueKey } from './queue'
import './QueuedMessages.css'

/** Sends the first queued message now, interrupting the agent; in a reply box with text, sends that instead. */
export const SEND_NOW_BINDING = 'mod+shift+enter'
/** Opens the last queued message for editing. */
export const EDIT_QUEUED_BINDING = 'mod+alt+e'
/** Removes the last queued message. */
export const REMOVE_QUEUED_BINDING = 'mod+alt+backspace'

/** The queued message open for editing on this page, if any. Opening it holds its queue (queue.ts). */
const useEditor = create<{ key?: QueueKey; id?: ID }>(() => ({}))

export function openQueuedEditor(key: QueueKey, id: ID): void {
  const open = useEditor.getState()
  if (open.key && open.key !== key) holdQueue(open.key, undefined)
  useEditor.setState({ key, id })
  holdQueue(key, id)
}

function closeQueuedEditor(key: QueueKey): void {
  if (useEditor.getState().key !== key) return
  useEditor.setState({ key: undefined, id: undefined })
  holdQueue(key, undefined)
}

/** Opens the last message of a queue for editing. */
export function editLastQueued(key: QueueKey): void {
  const last = queueOf(key).at(-1)
  if (last) openQueuedEditor(key, last.id)
}

/** Removes the last message of a queue. */
export function removeLastQueued(key: QueueKey): void {
  const last = queueOf(key).at(-1)
  if (last) removeQueuedMessage(key, last.id)
}

const NONE: QueuedMessage[] = []

/** A task's queued messages, under its thread. */
export function TaskQueue({ task }: { task: Task }) {
  return <QueuedMessages queueKey={task.id} messages={task.queue ?? NONE} agent="Tanomu" status={queueStatus(task.agent)} onSendNow={(id) => void sendQueuedNow(task.id, id)} />
}

function statusLine(status: QueueStatus, agent: string, editing: boolean): string {
  if (status === 'asking') return `Held until you answer ${agent} above.`
  if (status === 'stopped') return `Held while ${agent} is stopped. Send one now, or send anything to carry on.`
  if (status === 'ready') return editing ? `Goes to ${agent} when you’re done editing.` : `Going to ${agent}…`
  return `Queued. Goes to ${agent} when its turn ends.`
}

interface QueuedMessagesProps {
  queueKey: QueueKey
  messages: QueuedMessage[]
  /** Who reads them: "Scop" for a task's agent, "the Delegate". */
  agent: string
  /**
   * Working: the queue goes when the turn ends. Asking: it waits for your answer to a permission prompt. Stopped: it waits for your word. Ready: the turn is
   * over and the queue goes now, unless one of its messages is open for editing.
   */
  status: QueueStatus
  onSendNow: (id: ID) => void
  className?: string
}

/**
 * Messages waiting for the agent's turn to end, under the conversation. Each can be edited,
 * removed or sent now, which interrupts the agent. They go in order, as written, once the turn ends.
 */
export function QueuedMessages({ queueKey, messages, agent, status, onSendNow, className }: QueuedMessagesProps) {
  const reduced = useReducedMotion() ?? false
  const editing = useEditor((s) => (s.key === queueKey ? s.id : undefined))
  // Leaving the page with an editor open lets the queue go again.
  useEffect(() => () => closeQueuedEditor(queueKey), [queueKey])
  // A message that went (delivered, or removed elsewhere) closes its editor.
  useEffect(() => {
    if (editing && !messages.some((m) => m.id === editing)) closeQueuedEditor(queueKey)
  }, [editing, messages, queueKey])

  const enter = {
    initial: reduced ? { opacity: 0 } : { opacity: 0, y: 4 },
    animate: { opacity: 1, y: 0, transition: { duration: duration.fast, ease: ease.out } },
  }
  const section = { ...enter, exit: { opacity: 0, transition: { duration: duration.instant } } }
  // A message that goes folds away, so the ones under it close the gap instead of jumping.
  // No layout animation: the thread above keeps growing, and that would slide the queue around.
  const row = { ...enter, exit: reduced ? { opacity: 0, transition: { duration: duration.instant } } : { opacity: 0, height: 0, paddingTop: 0, transition: { duration: duration.fast, ease: ease.out } } }

  return (
    <AnimatePresence initial={false}>
      {messages.length > 0 && (
        <motion.section key="queue" className={cx('queued', className)} aria-label="Queued messages" {...section}>
          <header className="queued__head">
            <Clock size={12} className="queued__clock" />
            <span className="queued__status">{statusLine(status, agent, editing !== undefined)}</span>
          </header>
          <AnimatePresence initial={false}>
            {messages.map((message, index) => (
              <motion.div key={message.id} className="queued__row" {...row}>
                <QueuedRow
                  message={message}
                  first={index === 0}
                  editing={editing === message.id}
                  onEdit={() => openQueuedEditor(queueKey, message.id)}
                  onSave={(text) => {
                    editQueuedMessage(queueKey, message.id, text)
                    closeQueuedEditor(queueKey)
                  }}
                  onCancel={() => closeQueuedEditor(queueKey)}
                  onRemove={() => removeQueuedMessage(queueKey, message.id)}
                  onSendNow={() => onSendNow(message.id)}
                />
              </motion.div>
            ))}
          </AnimatePresence>
        </motion.section>
      )}
    </AnimatePresence>
  )
}

interface QueuedRowProps {
  message: QueuedMessage
  first: boolean
  editing: boolean
  onEdit: () => void
  onSave: (text: string) => void
  onCancel: () => void
  onRemove: () => void
  onSendNow: () => void
}

function QueuedRow({ message, first, editing, onEdit, onSave, onCancel, onRemove, onSendNow }: QueuedRowProps) {
  const files = [...(message.attachments ?? []), ...(message.links ?? []).flatMap((link) => link.attachments)]
  return (
    <article className="queued__item" data-editing={editing || undefined}>
      <span className="queued__avatar">
        <Avatar name="You" kind="user" size={20} />
      </span>
      {editing ? (
        <QueuedEditor text={message.text} onSave={onSave} onCancel={onCancel} />
      ) : (
        <>
          <div className="queued__content">
            {message.text && <Markdown text={message.text} className="queued__body" />}
            {files.length > 0 && <AttachmentStrip attachments={files} size="sm" />}
          </div>
          <div className="queued__actions">
            <Tooltip label="Edit">
              <IconButton size="sm" icon={<Pencil />} label="Edit queued message" onClick={onEdit} />
            </Tooltip>
            <Tooltip label="Remove">
              <IconButton size="sm" icon={<Trash2 />} label="Remove queued message" onClick={onRemove} />
            </Tooltip>
            <Tooltip label="Send now, interrupting" shortcut={first ? SEND_NOW_BINDING : undefined}>
              <IconButton size="sm" icon={<ArrowUp />} label="Send now" onClick={onSendNow} />
            </Tooltip>
          </div>
        </>
      )}
    </article>
  )
}

/** Edits a queued message in place: ↵ saves, ⇧↵ adds a line, Esc cancels. Emptied, it goes. */
function QueuedEditor({ text, onSave, onCancel }: { text: string; onSave: (text: string) => void; onCancel: () => void }) {
  const [value, setValue] = useState(text)
  const field = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    const el = field.current
    if (!el) return
    el.focus()
    el.setSelectionRange(el.value.length, el.value.length)
  }, [])
  const onKeyDown = (event: React.KeyboardEvent) => {
    const plainEnter = event.key === 'Enter' && !event.shiftKey && !event.altKey && !event.nativeEvent.isComposing
    if (plainEnter || chordFromEvent(event.nativeEvent) === 'mod+enter') {
      event.preventDefault()
      event.stopPropagation()
      onSave(value)
    } else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      onCancel()
    }
  }
  return (
    <div className="queued__editor">
      <TextArea ref={field} bare rows={1} className="queued__field" data-keeps-text aria-label="Queued message" value={value} onChange={(event) => setValue(event.target.value)} onKeyDown={onKeyDown} />
      <div className="queued__editor-bar">
        <Button size="sm" variant="ghost" onClick={onCancel} shortcut="Esc">
          Cancel
        </Button>
        <Button size="sm" variant="secondary" onClick={() => onSave(value)} shortcut="↵">
          Save
        </Button>
      </div>
    </div>
  )
}

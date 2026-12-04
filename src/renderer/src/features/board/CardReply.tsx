import type { ID } from '@shared/types'
import { SendButton, TextArea } from '@/ds'
import { replyToTask } from './agentActions'
import { closeCardReply } from './boardStore'
import { forgetDraft, useDraftState } from './drafts'
import './CardReply.css'

/**
 * A reply typed right on a board card: a free-text answer to a question, or a
 * question or change for work in Review (the card stays in Review while the
 * agent makes it). ↵ sends, ⇧↵ adds a line, Esc closes and throws the text away.
 * Leaving the board keeps it, for when you come back.
 */
export function CardReply({ taskId, placeholder }: { taskId: ID; placeholder: string }) {
  const draft = `${taskId}:card`
  const [text, setText] = useDraftState(draft, '')
  const send = () => {
    if (!text.trim()) return
    void replyToTask(taskId, text.trim())
    setText('')
    closeCardReply()
  }
  return (
    <div className="card-reply" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
      <TextArea
        bare
        autoFocus
        rows={1}
        className="card-reply__input"
        data-keeps-text
        placeholder={placeholder}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => !text.trim() && closeCardReply()}
        onKeyDown={(event) => {
          event.stopPropagation()
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault()
            send()
          } else if (event.key === 'Escape') {
            event.preventDefault()
            forgetDraft(draft)
            closeCardReply()
          }
        }}
      />
      <SendButton ready={text.trim().length > 0} shortcut="enter" onSend={send} />
    </div>
  )
}

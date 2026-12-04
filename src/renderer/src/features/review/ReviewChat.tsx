import { useRef } from 'react'
import { X } from '@/ds/icons'
import type { Project, Task } from '@shared/types'
import { IconButton, Tooltip } from '@/ds'
import { talkInReview } from '@/features/board/agentActions'
import { Composer } from '@/features/board/Composer'
import { Thread, useStickToBottom } from '@/features/board/Thread'
import { toggleChat } from './reviewActions'

/**
 * The task's conversation beside the review, so reviewing is a step in the
 * task, not a separate place. Ask the agent about the change or ask for a
 * different one: it answers or edits right here, the diff and brief update in
 * place, and the card stays in Review until you approve.
 */
export function ReviewChat({ task, project }: { task: Task; project: Project }) {
  const scroll = useRef<HTMLDivElement>(null)
  // A conversation opens at its latest message, and follows new ones while you're at the bottom.
  useStickToBottom(scroll)
  return (
    <aside className="review-chat" aria-label="Conversation">
      <header className="review-chat__head">
        <span className="review-chat__title">Conversation</span>
        <Tooltip label="Hide the conversation" shortcut="t">
          <IconButton size="sm" icon={<X />} label="Hide the conversation" onClick={toggleChat} />
        </Tooltip>
      </header>
      <div ref={scroll} className="review-chat__scroll">
        <Thread task={task} project={project} scrollRef={scroll} />
      </div>
      <div className="review-chat__compose">
        <Composer task={task} project={project} draft={`${task.id}:review`} placeholder="Ask about the change, or ask for a different one…" onSend={(text, files) => void talkInReview(task.id, text, files)} />
      </div>
    </aside>
  )
}

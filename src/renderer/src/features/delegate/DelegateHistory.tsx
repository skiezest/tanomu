import { useEffect, useRef, type KeyboardEvent } from 'react'
import { motion } from 'motion/react'
import type { DelegateConversation } from '@shared/types'
import { Button, ease } from '@/ds'
import { timeAgo, useNow } from '@/features/board/time'
import { DelegateMessageView } from './DelegateMessageView'
import './DelegateHistory.css'

/** "Fix the paywall copy…": the first thing you said, on one line. */
export function conversationTitle(conversation: DelegateConversation): string {
  const first = conversation.messages.find((m) => m.author === 'user' && m.text.trim())
  return first?.text.trim().split('\n')[0] || 'Attachments'
}

interface HistoryListProps {
  conversations: DelegateConversation[]
  onOpen: (conversationId: string) => void
}

/** Earlier conversations, newest first. ↑↓ step, ↵ opens one. */
export function HistoryList({ conversations, onOpen }: HistoryListProps) {
  const now = useNow()
  const list = useRef<HTMLUListElement>(null)

  useEffect(() => list.current?.querySelector('button')?.focus(), [])

  const onKeyDown = (event: KeyboardEvent<HTMLUListElement>) => {
    const step = event.key === 'ArrowDown' || event.key === 'j' ? 1 : event.key === 'ArrowUp' || event.key === 'k' ? -1 : 0
    if (!step) return
    event.preventDefault()
    const buttons = Array.from(list.current?.querySelectorAll('button') ?? [])
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement)
    buttons[Math.max(0, Math.min(buttons.length - 1, at + step))]?.focus()
  }

  if (!conversations.length) return <p className="delegate-history__empty">Conversations you put away with New conversation show up here.</p>

  return (
    <ul className="delegate-history" ref={list} onKeyDown={onKeyDown} aria-label="Earlier conversations">
      {conversations.map((conversation, index) => {
        const started = conversation.messages[0]?.createdAt ?? conversation.endedAt
        return (
          <motion.li
            key={conversation.id}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2, ease: ease.out, delay: Math.min(index, 8) * 0.025 }}
          >
            <button type="button" className="delegate-history__row" onClick={() => onOpen(conversation.id)}>
              <span className="delegate-history__title">{conversationTitle(conversation)}</span>
              <span className="delegate-history__meta">
                {conversation.messages.length} {conversation.messages.length === 1 ? 'message' : 'messages'}
                <time dateTime={started}>{timeAgo(started, now)}</time>
              </span>
            </button>
          </motion.li>
        )
      })}
    </ul>
  )
}

interface PastConversationProps {
  conversation: DelegateConversation
  onContinue: () => void
}

/** An earlier conversation, read-only, with a way to pick it back up. */
export function PastConversation({ conversation, onContinue }: PastConversationProps) {
  return (
    <div className="delegate-island__messages">
      {conversation.messages.map((message) => (
        <DelegateMessageView key={message.id} message={message} />
      ))}
      <Button size="sm" variant="secondary" className="delegate-history__continue" onClick={onContinue}>
        Continue this conversation
      </Button>
    </div>
  )
}

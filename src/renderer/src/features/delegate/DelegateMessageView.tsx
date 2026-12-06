import { memo, useId, useState } from 'react'
import { ChevronRight } from '@/ds/icons'
import type { DelegateMessage } from '@shared/types'
import { Morph, cx } from '@/ds'
import { ChoiceList } from '@/features/board/ChoiceList'
import { AttachmentStrip } from '@/features/board/Attachments'
import { Markdown } from '@/features/board/Markdown'
import { fullDate, timeAgo, useNow } from '@/features/board/time'
import { ChangeRows } from './ChangeRows'
import { DelegateMark } from './DelegateMark'
import { sendToDelegate } from './delegate'
import { FixButton } from '@/features/fixes'
import { conversationOf, useScop } from '@/state/store'
import { PeerExchanges, PeerMessage, TaskAsk } from './PeerExchange'
import { QuestionBlock } from './QuestionBlock'
import { TicketRow } from './TicketRow'
import { workSummary } from './work'
import { SnippetView, answerSnippet } from '@/features/snippets'
import './DelegateMessageView.css'

/** One message: yours on the right, the Delegate's under its byline with its changes and tickets, or a relayed question. */
export const DelegateMessageView = memo(function DelegateMessageView({ message, latest = false }: { message: DelegateMessage; latest?: boolean }) {
  if (message.author === 'user') {
    return (
      <div className="delegate-message delegate-message--user">
        {message.attachments?.length ? <AttachmentStrip attachments={message.attachments} size="sm" /> : null}
        {message.text && <Markdown text={message.text} className="delegate-message__bubble" />}
      </div>
    )
  }

  // A relayed question carries its own header line, so it stands without the Delegate's byline.
  if (message.question) return <QuestionBlock message={{ ...message, question: message.question }} />
  // Another project's Delegate wrote this, under its own name.
  if (message.from) return <PeerMessage message={{ ...message, from: message.from }} />
  // So did one of this project's tasks, under its key.
  if (message.fromTask) return <TaskAsk message={{ ...message, fromTask: message.fromTask }} />

  const { taskRefs } = message
  return (
    <article className="delegate-message delegate-message--delegate">
      <DelegateByline at={message.createdAt} />
      {message.work && <WorkLine work={message.work} />}
      {message.text && <Markdown text={message.text} className="delegate-message__body" />}
      {message.fix && <FixButton fix={message.fix} since={message.createdAt} retry={{ label: 'Ask again', run: () => askAgain(message) }} className="delegate-message__fix" />}
      {message.exchanges?.length ? <PeerExchanges exchanges={message.exchanges} /> : null}
      {/* What it did comes before what it asks, so the question is the last thing you read. */}
      {message.changes?.length ? <ChangeRows messageId={message.id} changes={message.changes} autoFocus={latest} /> : null}
      {message.ask && <DelegateAsk ask={message.ask} id={message.id} open={latest} />}
      {message.snippet && <DelegateSnippet message={{ ...message, snippet: message.snippet }} />}
      {taskRefs?.length ? (
        <div className="delegate-message__tickets">
          {taskRefs.map((id) => (
            <TicketRow key={id} taskId={id} />
          ))}
        </div>
      ) : null}
    </article>
  )
})

/** Once its fix worked (Claude Code signed in): sends again what you said before the reply that couldn't finish. */
function askAgain(reply: DelegateMessage) {
  const state = useScop.getState()
  const projectId = reply.projectId ?? state.activeProjectId
  const conversation = conversationOf(state, projectId)
  const asked = conversation.slice(0, conversation.findIndex((m) => m.id === reply.id)).findLast((m) => m.author === 'user')
  if (asked) void sendToDelegate(asked.text, asked.attachments, [], projectId)
}

/** A question the Delegate asked with answers to pick from. It stays open until you say anything next. */
function DelegateAsk({ ask, id, open }: { ask: NonNullable<DelegateMessage['ask']>; id: string; open: boolean }) {
  return (
    <div className={cx('delegate-ask', !open && 'delegate-ask--settled')}>
      <Markdown text={ask.question} className="delegate-ask__question" />
      {open && <ChoiceList id={id} options={ask.options} multiple={ask.multiple} skippable onAnswer={(text) => void sendToDelegate(text)} />}
    </div>
  )
}

/** A snippet under the Delegate's reply. Answerable while its conversation is the current one; in history it shows what was sent. */
function DelegateSnippet({ message }: { message: DelegateMessage & { snippet: NonNullable<DelegateMessage['snippet']> } }) {
  const current = useScop((s) => s.delegate.some((m) => m.id === message.id))
  const projectId = useScop((s) => message.projectId ?? s.activeProjectId)
  const answer = current ? (action: number, picks: Record<string, number[]>) => void answerSnippet({ kind: 'delegate', messageId: message.id, projectId }, action, picks) : undefined
  return <SnippetView snippet={message.snippet} draftKey={message.id} onAnswer={answer} />
}

/** The Delegate at work: its mark, pulsing, and the current step. */
export function DelegateWorking({ activity }: { activity?: string }) {
  return (
    <div className="delegate-message delegate-message--delegate">
      <header className="delegate-message__byline">
        <DelegateMark live />
        <span className="delegate-message__activity" role="status">
          <Morph>{activity || 'Working'}</Morph>
        </span>
      </header>
    </div>
  )
}

/** How the turn went, folded: "Worked for 12 s · read 6 notes". It opens to the steps it took, as they showed live. */
function WorkLine({ work }: { work: NonNullable<DelegateMessage['work']> }) {
  const [open, setOpen] = useState(false)
  const stepsId = useId()
  const hasSteps = work.steps.length > 0
  return (
    <div className="delegate-work">
      <button
        type="button"
        className="delegate-work__line"
        aria-expanded={hasSteps ? open : undefined}
        aria-controls={hasSteps ? stepsId : undefined}
        disabled={!hasSteps}
        onClick={() => setOpen((o) => !o)}
      >
        {workSummary(work)}
        {hasSteps && <ChevronRight size={11} className={cx('delegate-work__chevron', open && 'delegate-work__chevron--open')} />}
      </button>
      {open && (
        <ol id={stepsId} className="delegate-work__steps">
          {work.steps.map((step, index) => (
            <li key={index}>{step}</li>
          ))}
        </ol>
      )}
    </div>
  )
}

function DelegateByline({ at }: { at: string }) {
  const now = useNow()
  return (
    <header className="delegate-message__byline">
      <DelegateMark />
      <span className="delegate-message__name">Delegate</span>
      <time className="delegate-message__time" dateTime={at} title={fullDate(at)}>
        {timeAgo(at, now)}
      </time>
    </header>
  )
}

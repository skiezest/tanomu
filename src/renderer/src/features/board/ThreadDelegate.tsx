import type { ThreadEntry } from '@shared/types'
import { Avatar } from '@/ds'
import { AgentActivity } from './AgentPulse'
import { Markdown } from './Markdown'
import { Time } from './ThreadParts'
import { authorName, avatarKind } from './threadModel'
import { TicketRow } from '@/features/delegate/TicketRow'
import { revealDelegate } from '@/features/delegate/delegate'
import './ThreadDelegate.css'

type DelegateEntry = Extract<ThreadEntry, { kind: 'delegate' }>

/**
 * The agent messaged its project's Delegate (src/shared/delegate-tasks.ts): what it asked, and under it
 * the Delegate's answer with the tasks it filed or acted on. Laid out like a comment, so it lines up
 * with the thread; "Delegate" opens the conversation where the exchange also shows.
 */
export function DelegateExchangeEntry({ entry, projectId }: { entry: DelegateEntry; projectId: string }) {
  const name = authorName(entry.agent)
  return (
    <article className="task-message task-delegate" aria-label={`${name} asked the Delegate`}>
      <header className="task-message__head">
        <Avatar name={name} kind={avatarKind(entry.agent)} size={20} />
        <span className="task-delegate__head">
          <span className="task-message__name">{name}</span> asked the{' '}
          <button type="button" className="task-delegate__link" title="Open the Delegate" onClick={() => revealDelegate(projectId)}>
            Delegate
          </button>
        </span>
        <Time iso={entry.createdAt} />
      </header>
      <div className="task-message__content">
        <Markdown text={entry.text} className="task-message__body" />
        <section className="task-delegate__reply" data-state={entry.state} aria-live="polite">
          <Avatar name="Delegate" kind="agent" size={16} live={entry.state === 'waiting'} />
          {entry.state === 'waiting' ? (
            <AgentActivity activity="Delegate is answering" className="task-delegate__activity" />
          ) : entry.state === 'answered' ? (
            <Markdown text={entry.reply ?? ''} className="task-delegate__answer" />
          ) : (
            <p className="task-delegate__error">{entry.error ?? 'It didn’t answer.'}</p>
          )}
        </section>
        {entry.taskRefs?.length ? (
          <div className="delegate-message__tickets task-delegate__tickets">
            {entry.taskRefs.map((id) => (
              <TicketRow key={id} taskId={id} />
            ))}
          </div>
        ) : null}
      </div>
    </article>
  )
}

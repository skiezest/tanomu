import type { DelegateExchange, DelegateMessage } from '@shared/types'
import { ArrowUpRight } from '@/ds/icons'
import { Avatar, ProjectMark, cx } from '@/ds'
import { AgentActivity } from '@/features/board/AgentPulse'
import { Markdown } from '@/features/board/Markdown'
import { fullDate, timeAgo, useNow } from '@/features/board/time'
import { isPanel, owned } from '@/state/owner'
import { taskKey, useScop } from '@/state/store'
import { revealDelegate } from './delegate'
import { openTask } from './openTask'
import './PeerExchange.css'

/**
 * Delegates talking to each other (src/shared/delegate-peers.ts). In the conversation that was
 * asked, the other Delegate's message reads under its project's mark and name, never as yours.
 * In the one that asked, each exchange sits under the reply that sent it: what went, and what
 * came back.
 */

/** Another project's Delegate wrote to this one. Its name opens that conversation. */
export function PeerMessage({ message }: { message: DelegateMessage & { from: string } }) {
  const now = useNow()
  const project = useScop((s) => s.projects.find((p) => p.id === message.from))
  const name = project?.name ?? 'Another project'
  return (
    <article className="delegate-message delegate-peer" aria-label={`From the ${name} Delegate`}>
      <header className="delegate-message__byline">
        {project ? <ProjectMark name={project.name} color={project.color} image={project.image} size="sm" className="delegate-peer__mark" /> : null}
        <PeerName projectId={message.from} name={name} />
        <time className="delegate-message__time" dateTime={message.createdAt} title={fullDate(message.createdAt)}>
          {timeAgo(message.createdAt, now)}
        </time>
      </header>
      <Markdown text={message.text} className="delegate-peer__bubble" />
    </article>
  )
}

/**
 * One of this project's tasks' agents wrote to the Delegate (src/shared/delegate-tasks.ts): under the
 * agent's mark, the task's key and title, which open the task, then its words.
 */
export function TaskAsk({ message }: { message: DelegateMessage & { fromTask: string } }) {
  const now = useNow()
  const task = useScop((s) => s.tasks.find((t) => t.id === message.fromTask))
  const project = useScop((s) => s.projects.find((p) => p.id === task?.projectId))
  const key = task && project ? taskKey(project, task) : undefined
  const label = key ? `${key}’s agent` : 'A task’s agent'
  return (
    <article className="delegate-message delegate-peer" aria-label={`From ${label}`}>
      <header className="delegate-message__byline">
        <Avatar name={task?.title ?? 'Task'} kind="agent" size={16} />
        {task && project && key ? (
          <button type="button" className="delegate-message__name delegate-peer__name delegate-task__name" title={`Open ${key}`} onClick={() => openTask(project, task.id)}>
            <span className="delegate-task__key">{key}</span>
            <span className="delegate-task__title">{task.title}</span>
          </button>
        ) : (
          <span className="delegate-message__name">{label}</span>
        )}
        <time className="delegate-message__time delegate-task__time" dateTime={message.createdAt} title={fullDate(message.createdAt)}>
          {timeAgo(message.createdAt, now)}
        </time>
      </header>
      <Markdown text={message.text} className="delegate-peer__bubble" />
    </article>
  )
}

/** What this Delegate sent other Delegates in one reply, each with its answer. */
export function PeerExchanges({ exchanges }: { exchanges: DelegateExchange[] }) {
  return (
    <div className="delegate-exchanges">
      {exchanges.map((exchange) => (
        <PeerExchangeView key={exchange.id} exchange={exchange} />
      ))}
    </div>
  )
}

const STATE_LABEL: Record<DelegateExchange['state'], string> = { waiting: 'Waiting', answered: 'Answered', failed: 'No answer' }

function PeerExchangeView({ exchange }: { exchange: DelegateExchange }) {
  const project = useScop((s) => s.projects.find((p) => p.id === exchange.projectId))
  const name = project?.name ?? 'Another project'
  return (
    <section className={cx('delegate-exchange', `delegate-exchange--${exchange.state}`)} aria-label={`Message to the ${name} Delegate`}>
      <header className="delegate-exchange__header">
        <ArrowUpRight className="delegate-exchange__icon" aria-hidden />
        <span className="delegate-exchange__to">
          Asked <PeerName projectId={exchange.projectId} name={name} />
        </span>
        {exchange.state !== 'waiting' && <span className="delegate-exchange__state">{STATE_LABEL[exchange.state]}</span>}
      </header>
      <Markdown text={exchange.text} className="delegate-exchange__sent" />
      <div className="delegate-exchange__reply">
        {project ? <ProjectMark name={project.name} color={project.color} image={project.image} size="sm" className="delegate-exchange__mark" /> : null}
        {exchange.state === 'waiting' ? (
          <AgentActivity activity={`${name} Delegate is answering`} className="delegate-exchange__activity" />
        ) : exchange.state === 'answered' ? (
          <Markdown text={exchange.reply ?? ''} className="delegate-exchange__answer" />
        ) : (
          <p className="delegate-exchange__error">{exchange.error ?? 'It didn’t answer.'}</p>
        )}
      </div>
    </section>
  )
}

/** The menu bar panel shows the Delegate of the main window's project, so it switches that project. */
const switchProject = owned('delegate.switchProject', (projectId: string) => useScop.getState().setProject(projectId))
const openConversation = (projectId: string) => (isPanel ? switchProject(projectId) : revealDelegate(projectId))

/** "Opal Delegate", opening Opal's conversation. Plain text once the project is gone. */
function PeerName({ projectId, name }: { projectId: string; name: string }) {
  const exists = useScop((s) => s.projects.some((p) => p.id === projectId))
  if (!exists) return <span className="delegate-message__name">{name} Delegate</span>
  return (
    <button type="button" className="delegate-message__name delegate-peer__name" title={`Open ${name}’s Delegate`} onClick={() => openConversation(projectId)}>
      {name} Delegate
    </button>
  )
}

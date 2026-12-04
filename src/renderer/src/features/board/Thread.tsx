import { useEffect, useLayoutEffect, useMemo, useRef, type ReactNode, type RefObject } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import type { Project, Task } from '@shared/types'
import { ease, landing } from '@/ds'
import { useScop } from '@/state/store'
import { CreatedEntry, EventEntry, MessageEntry, ScreenshotEntry, StatusEntry } from './ThreadEntries'
import { sendToAgent, startOrResume } from './agentActions'
import { NoteProposalEntry } from './NoteProposal'
import { PrCommentView } from './PrComment'
import { ChoiceList } from './ChoiceList'
import { openQuestionOf } from './taskMeta'
import { isOwnMessage, lastOwnMessageId } from './ownMessages'
import { SubagentBlock } from './ThreadSubagent'
import { ToolGroup } from './ThreadTools'
import { buildThread, type ThreadItem } from './threadModel'
import { ReviewCard } from '@/features/review'
import { SnippetView, answerSnippet } from '@/features/snippets'
import { buildFeed, isReport, reviewHandover, type FeedItem } from './feed'
import { WorkBlock } from './ThreadWork'
import { DelegateExchangeEntry } from './ThreadDelegate'
import { TaskQueue } from './QueuedMessages'
import { prefersReducedMotion, scrollToEnd, stickToBottom } from './stickToBottom'
import './Thread.css'

const STAGGER_STEP = 0.03
const STAGGER_CAP = 10

interface ThreadProps {
  task: Task
  project: Project
  /** The scrolling ancestor, brought to the end when you send something. Its owner pins it there with useStickToBottom. */
  scrollRef: RefObject<HTMLElement | null>
}

/** The task's activity: messages, agent work, status changes and screenshots, newest last. */
export function Thread({ task, project, scrollRef }: ThreadProps) {
  // The open question gets its suggested answers right under it; the same question shows on the card and in the Delegate.
  const question = openQuestionOf(task, project)
  const live = task.agent.state === 'running' || task.agent.state === 'queued'
  // A finished review arrives as a card from the agent, under the move that handed the work over.
  const handover = useMemo(() => reviewHandover(task.thread, new Set(project.statuses.filter((s) => s.category === 'review').map((s) => s.id)))?.id, [task.thread, project.statuses])
  const items = useMemo(() => buildFeed(buildThread(task.thread), { live, keep: question?.entryId, review: handover }), [task.thread, live, question?.entryId, handover])
  const latestReport = useMemo(() => lastReportId(task.thread), [task.thread])
  useShowWhatYouSent(scrollRef, task.thread, task.queue?.at(-1)?.id)
  // Entries already there when the page opens rise in with a short stagger; later ones arrive on their own,
  // and what you send rises out of the reply box below it.
  const initialKeys = useRef(new Set(items.map((item) => item.key)))
  const sentLanding = landing({ reduced: useReducedMotion() ?? false })
  const replies = question?.options.length ? (
    <ChoiceList className="task-message__replies" id={question.entryId} options={question.options} multiple={question.multiple} skippable onAnswer={(text) => void sendToAgent(task.id, text)} />
  ) : undefined

  return (
    <section className="task-thread" aria-label="Activity">
      <h2 className="task-thread__title">Activity</h2>
      <div className="task-thread__list">
        <CreatedEntry at={task.createdAt} />
        <AnimatePresence>
          {items.map((item, index) => {
            const appeared = initialKeys.current.has(item.key)
            const arrival =
              !appeared && isYourMessage(item)
                ? { variants: sentLanding, initial: 'hidden', animate: 'visible' }
                : { initial: { opacity: 0, y: 4 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.24, ease: ease.out, delay: appeared ? Math.min(index, STAGGER_CAP) * STAGGER_STEP : 0 } }
            return (
              <motion.div key={item.key} {...arrival}>
                {item.type === 'work' ? (
                  <WorkBlock items={item.items} live={item.live} />
                ) : item.type === 'review' ? (
                  <ReviewCard task={task} project={project} at={item.at} />
                ) : (
                  <ThreadItemView
                    item={item.item}
                    project={project}
                    taskId={task.id}
                    replies={question?.entryId === item.key ? replies : undefined}
                    prompt={replies ? question?.prompt : undefined}
                    clamp={item.key !== latestReport}
                  />
                )}
              </motion.div>
            )
          })}
        </AnimatePresence>
        {/* Messages waiting for the turn to end, last: inside the list, so the thread follows them too. */}
        <TaskQueue task={task} />
      </div>
    </section>
  )
}

function ThreadItemView({ item, project, taskId, replies, prompt, clamp }: { item: ThreadItem; project: Project; taskId: string; replies?: ReactNode; prompt?: string; clamp?: boolean }) {
  if (item.type === 'tools') return <ToolGroup agent={item.agent} tools={item.tools} />
  if (item.type === 'subagent') return <SubagentBlock entry={item.entry} tools={item.tools} />
  const { entry } = item
  switch (entry.kind) {
    case 'message': {
      // A snippet sits under the agent's words, and is answered right there.
      const below = entry.snippet ? (
        <>
          <SnippetView snippet={entry.snippet} draftKey={entry.id} onAnswer={(action, picks) => void answerSnippet({ kind: 'task', taskId, entryId: entry.id }, action, picks)} />
          {replies}
        </>
      ) : (
        replies
      )
      return <MessageEntry entry={replies && prompt ? { ...entry, text: prompt } : entry} replies={below} clamp={clamp && !below && entry.author === 'agent'} />
    }
    case 'status':
      return <StatusEntry entry={entry} project={project} />
    case 'screenshot':
      return <ScreenshotEntry entry={entry} />
    case 'event':
      return <TaskEventEntry entry={entry} taskId={taskId} />
    case 'proposal':
      return <NoteProposalEntry entry={entry} taskId={taskId} />
    case 'pr-comment':
      return <PrCommentView entry={entry} taskId={taskId} />
    case 'delegate':
      return <DelegateExchangeEntry entry={entry} projectId={project.id} />
  }
}

/** A message you just wrote here yourself, as opposed to the agent's or one the Delegate passed on. */
function isYourMessage(item: FeedItem): boolean {
  return item.type === 'item' && item.item.type === 'entry' && isOwnMessage(item.item.entry)
}

/** An event, and once its fix worked (Claude Code signed in) the offer to start the failed run again, while the agent is idle. */
function TaskEventEntry({ entry, taskId }: { entry: Extract<Task['thread'][number], { kind: 'event' }>; taskId: string }) {
  const failed = useScop((s) => s.tasks.find((t) => t.id === taskId)?.agent.state === 'error')
  const retry = entry.fix && entry.tone === 'danger' && failed ? { label: 'Start again', run: () => void startOrResume(taskId) } : undefined
  return <EventEntry entry={entry} retry={retry} />
}

/** The agent's latest report shows whole; older ones fold to a few lines. */
function lastReportId(thread: Task['thread']): string | undefined {
  for (let i = thread.length - 1; i >= 0; i--) {
    const entry = thread[i]
    if (entry.kind === 'message' && entry.author === 'agent' && isReport(entry.text)) return entry.id
  }
  return undefined
}

/**
 * Opens a conversation's scroll container at its latest message, before the first paint,
 * and keeps it there while it grows as long as the reader was at the bottom (see stickToBottom).
 * Call it from the component that owns the container: a child's layout effect runs before the
 * parent's ref is set. Remount (key) the owner to start over for another task.
 */
export function useStickToBottom(scrollRef: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const scroller = scrollRef.current
    if (!scroller) return
    const stick = stickToBottom(scroller, { reduced: prefersReducedMotion })
    const onScroll = () => stick.onScroll()
    // Watch what's inside, not the container: its own size only changes with the window.
    const observer = new ResizeObserver(() => stick.onResize())
    for (const child of scroller.children) observer.observe(child)
    scroller.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      scroller.removeEventListener('scroll', onScroll)
      observer.disconnect()
    }
  }, [scrollRef])
}

/** Brings the end of the thread into view when you send or queue something, even if you had scrolled up to read. */
function useShowWhatYouSent(scrollRef: RefObject<HTMLElement | null>, thread: Task['thread'], lastQueued?: string) {
  const latest = `${lastOwnMessageId(thread)}:${lastQueued}`
  const shown = useRef(latest)
  useEffect(() => {
    if (latest === shown.current) return
    shown.current = latest
    scrollToEnd(scrollRef.current, prefersReducedMotion())
  }, [scrollRef, latest])
}

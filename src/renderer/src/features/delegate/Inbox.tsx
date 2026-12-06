import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { ChevronRight } from '@/ds/icons'
import type { PermissionAnswer } from '@shared/bridge'
import type { Project, Task } from '@shared/types'
import { Kbd, SendButton, StatusIcon, TextArea, cx, ease, isTypingTarget } from '@/ds'
import { answerPermission, replyToTask, sendToAgent } from '@/features/board'
import { Markdown } from '@/features/board/Markdown'
import { ChoiceList } from '@/features/board/ChoiceList'
import { clearPicks, togglePick, usePicks } from '@/features/board/picks'
import { answerText, parseQuestion } from '@/features/board/question'
import { ReplyChip, ReplyChips } from '@/features/board/ReplyChips'
import { ResultIcons, useReviewResults } from '@/features/board/ResultIcons'
import { statusOfCategory } from '@/features/board/taskMeta'
import { timeAgo, useNow } from '@/features/board/time'
import { taskKey, useActiveProject, useScop } from '@/state/store'
import { keepPlace, step, waitingItems, type InboxItem } from './inbox-items'
import { replyKeys } from './keys'
import { useInboxCollapsed } from './inboxCollapsed'
import { openTask } from './openTask'
import './Inbox.css'

interface InboxProps {
  /** The focusable list, so the message box can hand the keyboard over (↑). */
  listRef: RefObject<HTMLDivElement | null>
  /** Hands the keyboard back to the message box. */
  onLeave: () => void
}

/**
 * Everything waiting on you in the project you're in, at the top of its Delegate:
 * permissions, then questions, then reviews. Step through with J/K (or ↑↓),
 * answer with a number, A allows a permission, R replies or denies with a note,
 * ↵ opens the task. A review only says it's ready and what came back: you approve
 * or send it back on the task page, once you've seen the work. It reads the
 * same question and review the card and the ticket show, so acting anywhere
 * settles it here too.
 *
 * The header folds the list away to its title and count, and stays folded until
 * you open it again; stepping in with the keyboard opens it.
 */
export function Inbox({ listRef, onLeave }: InboxProps) {
  const tasks = useScop((s) => s.tasks)
  const projects = useScop((s) => s.projects)
  const project = useActiveProject()
  // Each project's Delegate brings its own project's questions and reviews; other projects' wait in theirs.
  const items = useMemo(() => waitingItems(tasks, [project]), [tasks, project])
  const [index, setIndex] = useState(0)
  const [replying, setReplying] = useState(false)
  // The selected item opens up only while you're in the inbox; otherwise it stays a few quiet rows.
  const [focused, setFocused] = useState(false)
  const [collapsed, setCollapsed] = useInboxCollapsed()
  const previous = useRef(items)

  // Answered items leave; stay on the same task, or on the one that took its place.
  useEffect(() => {
    setIndex((i) => keepPlace(previous.current, items, i))
    previous.current = items
  }, [items])

  if (!items.length) return null
  const current = items[Math.min(index, items.length - 1)]
  const lookup = (item: InboxItem) => {
    const task = tasks.find((t) => t.id === item.taskId)!
    return { task, project: projects.find((p) => p.id === task.projectId)! }
  }

  const act = (item: InboxItem, action: InboxAction) => {
    const { task, project } = lookup(item)
    if (action === 'open') openTask(project, task.id)
    else if (action === 'reply') setReplying(true)
    else if ('decision' in action) void answerPermission(task.id, action.decision)
    else if ('toggle' in action) togglePick(action.toggle.questionId, action.toggle.index)
    else void sendToAgent(task.id, action.answer)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented || isTypingTarget(event.target) || event.metaKey || event.ctrlKey || event.altKey) return
    // The header is a button: ↵ and Space on it fold the list, they don't act on an item.
    if ((event.target as HTMLElement).closest('.delegate-inbox__head')) {
      if (event.key === 'Escape') onLeave()
      return
    }
    const handled = () => {
      event.preventDefault()
      event.stopPropagation()
    }
    const key = event.key.toLowerCase()
    // Folded, there is nothing to act on: the keys that step or answer open it first.
    if (collapsed) {
      if (key === 'escape') {
        handled()
        onLeave()
      } else if (['j', 'k', 'arrowdown', 'arrowup', 'enter', 'o'].includes(key)) {
        handled()
        setCollapsed(false)
      }
      return
    }
    if (key === 'j' || key === 'arrowdown') {
      handled()
      setReplying(false)
      return setIndex((i) => step(i, 1, items.length))
    }
    if (key === 'k' || key === 'arrowup') {
      handled()
      setReplying(false)
      return setIndex((i) => step(i, -1, items.length))
    }
    const action: InboxAction | undefined =
      key === 'enter' && current.kind === 'question'
        ? (ticked(current) ?? 'open')
        : key === 'enter' || key === 'o'
        ? 'open'
        : key === 'r' && current.kind !== 'review'
          ? 'reply'
          : key === 'a' && current.kind === 'permission'
            ? { decision: 'allow' }
            : /^[1-9]$/.test(key)
              ? numbered(current, Number(key))
              : undefined
    if (action) {
      handled()
      act(current, action)
    } else if (key === 'escape') {
      handled()
      onLeave()
    }
  }

  return (
    <div
      ref={listRef}
      className="delegate-inbox"
      data-collapsed={collapsed || undefined}
      tabIndex={0}
      role="listbox"
      aria-label="Waiting on you"
      onKeyDown={onKeyDown}
      onFocus={() => setFocused(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false)
      }}
    >
      <button
        type="button"
        className="delegate-inbox__head"
        aria-expanded={!collapsed}
        aria-controls="delegate-inbox-list"
        onClick={() => {
          setCollapsed(!collapsed)
          setReplying(false)
        }}
      >
        <span className="delegate-inbox__title">Waiting on you</span>
        <span className="delegate-inbox__count">{items.length}</span>
        <ChevronRight size={12} className="delegate-inbox__chevron" />
        <span className="delegate-inbox__keys" aria-hidden>
          {collapsed ? null : focused ? (
            <>
              <Kbd>J</Kbd>
              <Kbd>K</Kbd>
              <span>to step</span>
            </>
          ) : (
            <>
              <Kbd>↑</Kbd>
              <span>to answer</span>
            </>
          )}
        </span>
      </button>
      <AnimatePresence initial={false}>
        {!collapsed && (
          <motion.div
            key="list"
            className="delegate-inbox__fold"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2, ease: ease.out }}
          >
            <ul id="delegate-inbox-list" className="delegate-inbox__list">
              <AnimatePresence initial={false}>
                {items.map((item) => {
                  const { task, project } = lookup(item)
                  const selected = item === current
                  return (
                    <motion.li
                      key={`${item.kind}:${item.taskId}`}
                      layout="position"
                      role="option"
                      aria-selected={selected}
                      className={cx('delegate-inbox__item', selected && focused && 'delegate-inbox__item--selected')}
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={{ duration: 0.18, ease: ease.out }}
                      onClick={() => {
                        setIndex(items.indexOf(item))
                        setReplying(false)
                      }}
                    >
                      <ItemRow item={item} task={task} project={project} />
                      {selected && focused && (
                        <ItemDetail
                          item={item}
                          task={task}
                          project={project}
                          replying={replying}
                          onAct={(action) => act(item, action)}
                          onReplyDone={() => {
                            setReplying(false)
                            listRef.current?.focus()
                          }}
                        />
                      )}
                    </motion.li>
                  )
                })}
              </AnimatePresence>
            </ul>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

type InboxAction = 'open' | 'reply' | { answer: string } | { decision: PermissionAnswer['decision'] } | { toggle: { questionId: string; index: number } }

/** What number key `n` does on an item: pick the n-th answer it offers, or tick it when it takes several. */
function numbered(item: InboxItem, n: number): InboxAction | undefined {
  if (item.kind === 'permission') {
    const option = item.request.options?.[n - 1]
    return option && { decision: option.decision }
  }
  if (item.kind !== 'question') return undefined
  const { options, multiple } = parseQuestion(item.text, item.choices)
  const option = options[n - 1]
  if (!option) return undefined
  return multiple ? { toggle: { questionId: item.entryId, index: n - 1 } } : { answer: option.label }
}

/** ↵ on a question with answers ticked sends them. */
function ticked(item: Extract<InboxItem, { kind: 'question' }>): InboxAction | undefined {
  const picked = usePicks.getState()[item.entryId]
  if (!picked?.length) return undefined
  const { options } = parseQuestion(item.text, item.choices)
  clearPicks(item.entryId)
  return { answer: answerText(picked.map((i) => options[i].label)) }
}

const WHAT: Record<InboxItem['kind'], string> = { permission: 'wants to', question: 'asks', review: 'review' }

function ItemRow({ item, task, project }: { item: InboxItem; task: Task; project: Project }) {
  const now = useNow()
  const category = item.kind === 'review' ? 'review' : 'input'
  const status = statusOfCategory(project, category)
  return (
    <div className="delegate-inbox__row">
      <StatusIcon category={category} color={status?.color ?? 'mono'} size={12} />
      <span className="delegate-inbox__key">{taskKey(project, task)}</span>
      <span className={cx('delegate-inbox__what', item.kind === 'permission' && item.request.risk && 'delegate-inbox__what--risk')}>{WHAT[item.kind]}</span>
      {item.kind === 'permission' ? <code className="delegate-inbox__text delegate-inbox__command">{item.request.summary}</code> : <span className="delegate-inbox__text">{task.title}</span>}
      <time className="delegate-inbox__time" dateTime={item.since}>
        {timeAgo(item.since, now)}
      </time>
    </div>
  )
}

interface ItemDetailProps {
  item: InboxItem
  task: Task
  project: Project
  replying: boolean
  onAct: (action: InboxAction) => void
  onReplyDone: () => void
}

function ItemDetail({ item, task, project, replying, onAct, onReplyDone }: ItemDetailProps) {
  if (item.kind === 'review') return <ReviewDetail task={task} onOpen={() => onAct('open')} />
  const question = parseQuestion(item.text, item.kind === 'question' ? item.choices : undefined)
  const body = question.prompt || item.text
  return (
    <motion.div className="delegate-inbox__detail" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.16, ease: ease.out }}>
      {item.kind === 'permission' && <p className="delegate-inbox__task">{task.title}{item.request.queued ? ` · ${item.request.queued} more waiting` : ''}</p>}
      {body && <Markdown text={body} className="delegate-inbox__body" />}
      {item.kind === 'question' && question.options.length > 0 && (
        <ChoiceList className="delegate-inbox__choices" id={item.entryId} options={question.options} multiple={question.multiple} numbered onAnswer={(answer) => onAct({ answer })} onReply={() => onAct('reply')} />
      )}
      <ReplyChips className="delegate-inbox__actions">
        {item.kind === 'permission' &&
          (item.request.options ?? []).map((option, i) => (
            <ReplyChip key={option.label} keyHint={String(i + 1)} primary={i === 0} title={option.label} onClick={() => onAct({ decision: option.decision })}>
              <Markdown inline text={option.label} />
            </ReplyChip>
          ))}
        <ReplyChip keyHint="R" onClick={() => onAct('reply')}>
          {item.kind === 'permission' ? 'Deny with a note…' : 'Reply…'}
        </ReplyChip>
        <ReplyChip keyHint="↵" onClick={() => onAct('open')}>
          Open
        </ReplyChip>
      </ReplyChips>
      {replying && <InlineReply placeholder={item.kind === 'permission' ? `Deny, and tell ${taskKey(project, task)} why…` : `Answer ${taskKey(project, task)}…`} taskId={task.id} onDone={onReplyDone} />}
    </motion.div>
  )
}

/** A review: what came back, and Open. Approving or sending it back happens on the task page, where the work can be seen. */
function ReviewDetail({ task, onOpen }: { task: Task; onOpen: () => void }) {
  const results = useReviewResults(task)
  return (
    <motion.div className="delegate-inbox__detail" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.16, ease: ease.out }}>
      <ResultIcons items={results} />
      <ReplyChips className="delegate-inbox__actions">
        <ReplyChip keyHint="↵" primary onClick={onOpen}>
          Open
        </ReplyChip>
      </ReplyChips>
    </motion.div>
  )
}

function InlineReply({ placeholder, taskId, onDone }: { placeholder: string; taskId: string; onDone: () => void }) {
  const [text, setText] = useState('')
  const send = () => {
    if (!text.trim()) return
    void replyToTask(taskId, text.trim())
    setText('')
    onDone()
  }
  const keys = replyKeys(send)
  return (
    <div className="delegate-inbox__reply" onClick={(event) => event.stopPropagation()}>
      <TextArea
        bare
        autoFocus
        rows={1}
        className="delegate-inbox__input"
        placeholder={placeholder}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            return onDone()
          }
          if (event.key === 'Enter' && !event.shiftKey && !event.metaKey && !event.ctrlKey) {
            event.preventDefault()
            return send()
          }
          keys(event)
        }}
      />
      <SendButton ready={text.trim().length > 0} shortcut="enter" onSend={send} />
    </div>
  )
}

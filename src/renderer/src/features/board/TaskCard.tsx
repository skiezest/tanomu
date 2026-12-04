import { memo, useEffect, useRef, useState, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { useSortable } from '@dnd-kit/sortable'
import { AlertCircle, ArrowRight, Ban, Check, Play, RotateCcw, Square, ArrowUpRight, Laptop, UserRound } from '@/ds/icons'
import { cardAccount, runsOnAccount } from '@shared/accounts'
import { LOCAL_RUNTIMES, isLocalModel, localLabel, parseLocalModel } from '@shared/local-models'
import { AGENT_PHASES, type AgentPhase, type Project, type Status, type Task } from '@shared/types'
import { canStop } from '@shared/agent-stop'
import { Badge, ContextMenu, Morph, PriorityIcon, Shortcut, StatusIcon, contextPoint, priorityLabels, cornerOf, cx, inPhase, spring, toast, type ContextMenuPoint, type MenuItem } from '@/ds'
import { taskKey, useScop } from '@/state/store'
import { isResumable, sendToAgent, startOrResume, stopAgent } from './agentActions'
import { PulseDot } from './AgentPulse'
import { startsOnce, useWaiting, type Waiting } from './blockers'
import { openCardReply, useBoard } from './boardStore'
import { cardAgentRows } from './cardAgents'
import { useNow } from './time'
import { CardReply } from './CardReply'
import { Markdown } from './Markdown'
import { phaseOf } from './progress'
import { PrCardChip } from './PrLink'
import { ResultIcons, useReviewResults } from './ResultIcons'
import { parseQuestion } from './question'
import { ChoiceList } from './ChoiceList'
import { STOP_AGENT_BINDING, StopAgentButton } from './StopAgent'
import { isAgentBusy, openQuestionOf, statusById } from './taskMeta'
import { attachFiles, useFileDrop } from './useAttachFiles'
import './TaskCard.css'

interface TaskCardProps {
  task: Task
  project: Project
  showLabels: boolean
  /** The card's task already belongs in another column; it waits here until the user lets go of it. */
  movingTo?: Status
  /** The column the card shows in while it waits. */
  heldIn?: Status
}

/**
 * A card on the board. It is a sortable item for drag and drop and a shared
 * layout element, so when an agent moves the task to another column the card
 * lifts and glides there instead of jumping.
 */
export const TaskCard = memo(function TaskCard({ task, project, showLabels, movingTo, heldIn }: TaskCardProps) {
  const focused = useScop((s) => s.focusedTaskId === task.id)
  const replying = useBoard((s) => s.replyingTaskId === task.id)
  const { setNodeRef, attributes, listeners, isDragging } = useSortable({ id: task.id })
  const card = useCardHandlers(task, project, focused)

  return (
    <motion.div
      ref={(el: HTMLDivElement | null) => {
        card.node.current = el
        setNodeRef(el)
      }}
      layout="position"
      layoutId={`task-card-${task.id}`}
      transition={spring.glide}
      onLayoutAnimationStart={() => card.node.current?.setAttribute('data-gliding', 'true')}
      onLayoutAnimationComplete={() => card.node.current?.removeAttribute('data-gliding')}
      className="task-card-slot"
      data-task-id={task.id}
      data-file-over={card.fileOver || undefined}
      {...card.handlers}
      {...attributes}
      {...listeners}
      tabIndex={-1}
    >
      <TaskCardBody
        task={task}
        project={project}
        showLabels={showLabels}
        focused={focused}
        placeholder={isDragging}
        movingTo={movingTo}
        heldIn={heldIn}
        replying={replying}
      />
      {card.menu}
    </motion.div>
  )
})

/**
 * What a card and a list row share: clicking opens the task, pointing focuses it, files
 * dropped on it attach to its task, and its right-click menu (also on ⇧F10 or the menu key).
 */
export function useCardHandlers(task: Task, project: Project, focused: boolean) {
  const node = useRef<HTMLDivElement | null>(null)
  const [menuAt, setMenuAt] = useState<ContextMenuPoint>()
  const menuAsked = useBoard((s) => s.cardMenuTaskId === task.id)
  useEffect(() => {
    if (!menuAsked) return
    if (node.current) setMenuAt(cornerOf(node.current))
    useBoard.setState({ cardMenuTaskId: undefined })
  }, [menuAsked])
  // Files dropped on a card are attached to its task, without opening it.
  const drop = useFileDrop(async (files) => {
    const added = await attachFiles(project.id, files)
    const latest = useScop.getState().tasks.find((t) => t.id === task.id)
    if (!latest || !added.length) return
    useScop.getState().updateTask(task.id, { attachments: [...latest.attachments, ...added] })
    toast({ title: `Attached to ${taskKey(project, task)}`, body: added.length === 1 ? added[0].name : `${added.length} files` })
  })

  // Finished work opens on its task page, with the result at the top; the full review is one key (D) away there.
  const open = () => useScop.getState().navigate({ kind: 'task', taskId: task.id })
  const point = () => {
    useBoard.setState({ hoveredTaskId: task.id, keyboardFocus: false })
    if (!focused) useScop.getState().setUi({ focusedTaskId: task.id })
  }
  const leave = () => {
    if (useBoard.getState().hoveredTaskId === task.id) useBoard.setState({ hoveredTaskId: undefined })
  }

  return {
    node,
    fileOver: drop.dragging,
    handlers: {
      ...drop.handlers,
      onClick: open,
      onPointerEnter: point,
      onPointerLeave: leave,
      onContextMenu: (event: React.MouseEvent) => {
        event.preventDefault()
        point()
        setMenuAt(contextPoint(event))
      },
    },
    menu: (
      <ContextMenu at={menuAt} onClose={() => setMenuAt(undefined)} items={cardActions(task)} onSelect={(action) => runCardAction(task.id, action)} label={`${taskKey(project, task)} actions`} />
    ),
  }
}

type CardAction = 'open' | 'start' | 'stop'

/** The card's right-click menu: open it, and Stop whenever its agent is alive or on its way (else start it). */
function cardActions(task: Task): MenuItem<CardAction>[] {
  const open: MenuItem<CardAction> = { value: 'open', label: 'Open', icon: <ArrowUpRight />, hint: <Shortcut binding="enter" /> }
  if (canStop(task.agent)) return [open, { value: 'stop', label: 'Stop agent', icon: <Square />, hint: <Shortcut binding={STOP_AGENT_BINDING} /> }]
  const resumable = isResumable(task)
  const label = task.agent.state === 'idle' ? 'Start agent' : resumable ? 'Resume agent' : 'Run agent again'
  return [open, { value: 'start', label, icon: task.agent.state === 'idle' || resumable ? <Play /> : <RotateCcw />, hint: <Shortcut binding="mod+enter" /> }]
}

function runCardAction(taskId: string, action: CardAction) {
  if (action === 'open') useScop.getState().navigate({ kind: 'task', taskId })
  else if (action === 'stop') void stopAgent(taskId)
  else void startOrResume(taskId)
}

interface TaskCardBodyProps extends TaskCardProps {
  focused?: boolean
  /** The slot left behind while the card is dragged. */
  placeholder?: boolean
  /** The copy that follows the pointer. */
  lifted?: boolean
  /** The inline reply box is open. */
  replying?: boolean
}

export function TaskCardBody({ task, project, showLabels, focused, placeholder, lifted, movingTo, heldIn, replying }: TaskCardBodyProps) {
  const labels = showLabels ? project.labels.filter((l) => task.labelIds.includes(l.id)) : []
  const busy = isAgentBusy(task)
  const category = statusById(project, task.statusId)?.category
  const question = openQuestionOf(task, project)
  const waiting = useWaiting(task)
  const settled = category === 'done' || category === 'canceled'
  return (
    <article
      className={cx('task-card', lifted && 'task-card--lifted')}
      data-focused={focused || undefined}
      data-placeholder={placeholder || undefined}
      data-live={busy || undefined}
      data-category={category}
      data-asking={question ? true : undefined}
    >
      {busy && (
        <span className="task-card__edge" aria-hidden>
          <span ref={inPhase} className="task-card__edge-light" />
        </span>
      )}
      <header className="task-card__head">
        <span className="task-card__key">{taskKey(project, task)}</span>
        <AnimatePresence initial={false}>
          {movingTo && (
            <motion.span
              key="moving"
              className="task-card__moving"
              initial={{ opacity: 0, x: -4 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0 }}
              transition={spring.layout}
            >
              <ArrowRight size={11} />
              {movingTo.name}
            </motion.span>
          )}
        </AnimatePresence>
        {!lifted && !placeholder && <StopAgentButton task={task} className="task-card__stop" />}
      </header>
      <div className="task-card__title">{task.title || <span className="task-card__untitled">Untitled</span>}</div>
      <footer className="task-card__meta">
        {/* Like a Things field: priority shows once it's set. */}
        {task.priority !== 0 && (
          <span className="task-card__chip" title={`${priorityLabels[task.priority]} priority`}>
            <PriorityIcon priority={task.priority} />
          </span>
        )}
        {labels.map((label) => (
          <Badge key={label.id} color={label.color} size="sm">
            {label.name}
          </Badge>
        ))}
        <PrCardChip task={task} />
        <AccountChip task={task} project={project} />
        <LocalModelChip task={task} />
      </footer>
      {movingTo && heldIn && (heldIn.category === 'input' || heldIn.category === 'review') ? (
        <CardSettled task={task} column={heldIn} />
      ) : question ? (
        <CardQuestion task={task} project={project} question={question} replying={!!replying} />
      ) : category === 'review' && !busy ? (
        <CardReady task={task} />
      ) : waiting && !busy && !settled ? (
        <BlockedLine task={task} waiting={waiting} />
      ) : (
        <AgentLine task={task} settled={settled} />
      )}
    </article>
  )
}

/** The Claude account the task runs on, when it isn't the one its project's new work uses (the sidebar always says). */
function AccountChip({ task, project }: { task: Task; project: Project }) {
  const settings = useScop((s) => s.settings)
  const account = runsOnAccount(task, settings) ? cardAccount(task, project, settings) : undefined
  if (!account) return null
  return (
    <span className="task-card__account" title={`Runs on ${account.name}`}>
      <Badge size="sm" icon={<UserRound />}>
        {account.name}
      </Badge>
    </span>
  )
}

/** A task on a local model says so, by name: the model its last run went on, or before any run the one it will use. */
function LocalModelChip({ task }: { task: Task }) {
  const model = task.agent.state === 'idle' ? task.model : task.agent.model
  const parsed = parseLocalModel(model)
  if (!model || !isLocalModel(model) || !parsed) return null
  const where = LOCAL_RUNTIMES[parsed.runtime].name
  const label = `${task.agent.state === 'idle' ? 'Runs' : 'Ran'} on ${localLabel(model)}, a local model in ${where}`
  return (
    <span className="task-card__model" title={label} aria-label={label}>
      <Laptop size={11} />
      {localLabel(model)}
    </span>
  )
}

/** Needs you: the agent's question, its suggested answers (number keys pick them), and a free reply. */
function CardQuestion({ task, project, question, replying }: { task: Task; project: Project; question: NonNullable<ReturnType<typeof openQuestionOf>>; replying: boolean }) {
  const answer = (text: string) => void sendToAgent(task.id, text)
  return (
    <div className="task-card__ask">
      <Markdown text={question.prompt || question.text} className="task-card__question" />
      {question.snippet && !replying && (
        // A snippet needs its own room: the card names it and opens the task, where it is answered.
        <button
          type="button"
          className="choice task-card__snippet"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation()
            useScop.getState().navigate({ kind: 'task', taskId: task.id })
          }}
        >
          <span className="choice__text">
            <span className="choice__label">Open to answer</span>
          </span>
          <ArrowRight className="choice__go" aria-hidden />
        </button>
      )}
      {replying ? (
        <CardReply taskId={task.id} placeholder={`Answer ${taskKey(project, task)}…`} />
      ) : question.snippet ? null : (
        <ChoiceList id={question.entryId} options={question.options} multiple={question.multiple} numbered onAnswer={answer} onReply={() => openCardReply(task.id)} />
      )}
    </div>
  )
}

/**
 * A card you just answered, approved or replied to, waiting under your pointer
 * before it moves: it keeps the shape it had, with your decision in place of the
 * buttons, so nothing jumps out from under you.
 */
function CardSettled({ task, column }: { task: Task; column: Status }) {
  const said = lastUserMessage(task)
  if (column.category === 'input') {
    const asked = task.thread.findLast((e) => e.kind === 'message' && e.author === 'agent')
    const prompt = asked?.kind === 'message' ? parseQuestion(asked.text, asked.choices).prompt || asked.text : ''
    return (
      <div className="task-card__ask">
        {prompt && <Markdown text={prompt} className="task-card__question" />}
        <SettledLine>You answered · {said ?? '…'}</SettledLine>
      </div>
    )
  }
  return (
    <div className="task-card__ready">
      <Check size={12} className="task-card__ready-done" />
      <span className="task-card__ready-label">{said ? `You replied · ${said}` : 'Approved'}</span>
    </div>
  )
}

const SettledLine = ({ children }: { children: ReactNode }) => (
  <div className="task-card__settled">
    <Check size={12} />
    <span>{children}</span>
  </div>
)

/** What the user last said on the task since the agent last spoke, if anything. */
function lastUserMessage(task: Task): string | undefined {
  const last = task.thread.findLast((e) => e.kind === 'message')
  return last?.kind === 'message' && last.author === 'user' ? last.text : undefined
}

/**
 * Review: what came back, as icons, nothing to act on (the column already says
 * it's ready). Approving or sending it back happens on the task page, where the
 * work can be seen; clicking the card opens it.
 */
function CardReady({ task }: { task: Task }) {
  const results = useReviewResults(task, { pr: false })
  if (!results.length) return null
  return (
    <div className="task-card__ready">
      <ResultIcons items={results} className="task-card__results" />
    </div>
  )
}

function AgentLine({ task, settled }: { task: Task; settled: boolean }) {
  if (task.agent.state === 'queued') return <QueuedLine />
  if (isAgentBusy(task)) return <AgentWork task={task} />
  // A failure stops mattering once the task is done or canceled.
  if (task.agent.state === 'error' && !settled) {
    return (
      <div className="task-card__agent task-card__agent--error">
        <AlertCircle size={13} />
        Agent failed
      </div>
    )
  }
  return null
}

/** Not started: the tasks it waits on, and where the one it waits on stands. A held task starts by itself once they merge. */
function BlockedLine({ task, waiting }: { task: Task; waiting: Waiting }) {
  return (
    <div className="task-card__agent task-card__blocked" title={task.startWhenUnblocked ? startsOnce(waiting) : undefined}>
      <Ban size={13} />
      <span className="task-card__blocked-text">
        Blocked by <span className="task-card__blocked-key">{waiting.keys}</span>
      </span>
      {waiting.where && (
        <span className="task-card__blocked-where">
          <StatusIcon category={waiting.where.category} color={waiting.where.color} size={12} />
          {waiting.where.text}
        </span>
      )}
    </div>
  )
}

function QueuedLine() {
  return (
    <div className="task-card__queued">
      <span className="task-card__pill">Queued</span>
    </div>
  )
}

/** A working card: the phase strip, then one row per working agent. */
function AgentWork({ task }: { task: Task }) {
  return (
    <>
      <PhaseStrip phase={phaseOf(task)} />
      <AgentRows task={task} />
    </>
  )
}

const PHASE_LABELS: Record<AgentPhase, string> = { plan: 'Plan', build: 'Build', verify: 'Verify' }

/** Plan · Build · Verify: segments fill in as the agent moves on; the current one is brightest. */
function PhaseStrip({ phase }: { phase: AgentPhase }) {
  const current = AGENT_PHASES.indexOf(phase)
  return (
    <div className="task-card__phases" role="img" aria-label={`Phase: ${PHASE_LABELS[phase]}`}>
      {AGENT_PHASES.map((p, i) => (
        <span key={p} className="task-card__phase" data-state={i < current ? 'past' : i === current ? 'current' : 'next'}>
          {PHASE_LABELS[p]}
        </span>
      ))}
    </div>
  )
}

/** One row per working agent, separated by hairlines, inside the card. */
function AgentRows({ task }: { task: Task }) {
  const now = useNow(1000)
  const rows = cardAgentRows(task, now)
  return (
    <div className="task-card__agents" role="status">
      <AnimatePresence initial={false}>
        {rows.map((row) => (
          <motion.div
            key={row.id}
            className="task-card__agent-row"
            data-role={row.role}
            data-state={row.state}
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={spring.layout}
          >
            <span className="task-card__agent-mark">{row.state === 'running' ? <PulseDot /> : <Check size={11} />}</span>
            <span className="task-card__agent-name">
              {row.name}
            </span>
            <span className="task-card__agent-line">
              <Morph>{row.line}</Morph>
            </span>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  )
}

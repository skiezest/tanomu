import { AnimatePresence, motion } from 'motion/react'
import type { ID, Task } from '@shared/types'
import { PriorityIcon, StatusIcon, ease, priorityLabels } from '@/ds'
import { Ban } from '@/ds/icons'
import { AgentActivity } from '@/features/board/AgentPulse'
import { startsOnce, useWaiting } from '@/features/board/blockers'
import { ResultIcons, useReviewResults } from '@/features/board/ResultIcons'
import { isAgentBusy, statusById } from '@/features/board/taskMeta'
import { taskKey, useScop } from '@/state/store'
import { openTask } from './openTask'
import './TicketRow.css'

/**
 * A ticket the Delegate filed or acted on, as one Linear-style issue row:
 * status, key, title, priority. While its agent runs, the live step sits under
 * it; while it waits on other tasks, what it waits on; once the work is ready for
 * review, what came back, as icons. Clicking opens the task.
 */
export function TicketRow({ taskId }: { taskId: ID }) {
  const task = useScop((s) => s.tasks.find((t) => t.id === taskId))
  const project = useScop((s) => s.projects.find((p) => p.id === task?.projectId))
  if (!task || !project) return <div className="delegate-ticket delegate-ticket--gone">This task was deleted</div>

  const status = statusById(project, task.statusId)
  const busy = isAgentBusy(task)
  return (
    <motion.button
      type="button"
      className="delegate-ticket"
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.24, ease: ease.out }}
      onClick={() => openTask(project, task.id)}
    >
      <span className="delegate-ticket__row">
        {status && <StatusIcon category={status.category} color={status.color} />}
        <span className="delegate-ticket__key">{taskKey(project, task)}</span>
        <span className="delegate-ticket__title">{task.title || 'Untitled'}</span>
        <span className="delegate-ticket__priority" title={priorityLabels[task.priority]}>
          <PriorityIcon priority={task.priority} size={14} />
        </span>
      </span>
      <AnimatePresence initial={false}>
        {busy && (
          <motion.span
            className="delegate-ticket__live"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2, ease: ease.out }}
          >
            <AgentActivity activity={task.agent.activity} />
          </motion.span>
        )}
      </AnimatePresence>
      {status?.category === 'review' && !busy ? <TicketResults task={task} /> : !busy && <Waits task={task} />}
    </motion.button>
  )
}

/** "Blocked by SCP-12 · Working": the tasks this one waits on; the tooltip says when it starts. */
function Waits({ task }: { task: Task }) {
  const waiting = useWaiting(task)
  if (!waiting) return null
  return (
    <span className="delegate-ticket__waits" title={task.startWhenUnblocked ? startsOnce(waiting) : undefined}>
      <Ban size={12} />
      <span className="delegate-ticket__waits-text">
        Blocked by <span className="delegate-ticket__waits-key">{waiting.keys}</span>
        {waiting.where && ` · ${waiting.where.text}`}
      </span>
    </span>
  )
}

/** What came back from the work, as icons, once it is ready for review. */
function TicketResults({ task }: { task: Task }) {
  const results = useReviewResults(task)
  if (!results.length) return null
  return (
    <span className="delegate-ticket__results">
      <ResultIcons items={results} />
    </span>
  )
}

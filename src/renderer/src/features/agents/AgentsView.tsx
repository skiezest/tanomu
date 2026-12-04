import { useState, type ReactNode } from 'react'
import { motion } from 'motion/react'
import type { Project, Task } from '@shared/types'
import { EmptyState, Input, IslandHeader, Segmented, SendButton, StatusIcon, motionPresets } from '@/ds'
import { taskKey, useActiveProject, useScop } from '@/state/store'
import { StopAgentButton, sendToAgent } from '@/features/board'
import { AgentActivity } from '@/features/board/AgentPulse'
import { isAgentBusy, needsInput } from '@/features/board/taskMeta'
import { formatDuration, timeAgo, useNow } from '@/features/board/time'
import { parseQuestion, questionOf } from '@/features/board/question'
import { ChoiceList } from '@/features/board/ChoiceList'
import './AgentsView.css'

type Filter = 'all' | 'input' | 'working'

/**
 * One calm list of every agent in the project: questions waiting on you first,
 * with an inline reply, then what is running and what each agent is doing now.
 */
export function AgentsView({ filter: initial }: { filter?: 'input' | 'working' }) {
  const project = useActiveProject()
  const tasks = useScop((s) => s.tasks)
  const [filter, setFilter] = useState<Filter>(initial ?? 'all')
  const mine = tasks.filter((t) => t.projectId === project.id)
  const waiting = mine.filter((t) => needsInput(t, project))
  const working = mine.filter((t) => isAgentBusy(t) && !needsInput(t, project))

  return (
    <div className="agents">
      <IslandHeader
        title="Agents"
        actions={
          <Segmented
            id="agents-filter"
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'all', label: 'All' },
              { value: 'input', label: `Needs you ${waiting.length || ''}`.trim() },
              { value: 'working', label: `Working ${working.length || ''}`.trim() },
            ]}
          />
        }
      />
      <div className="agents__body">
        {waiting.length + working.length === 0 && (
          <EmptyState title="No agents running">
            Start an agent on a task with A, or ask the Delegate with ⌘J.
          </EmptyState>
        )}
        {filter !== 'working' && waiting.length > 0 && (
          <Group title="Needs you" count={waiting.length}>
            {waiting.map((task) => (
              <WaitingRow key={task.id} task={task} project={project} />
            ))}
          </Group>
        )}
        {filter !== 'input' && working.length > 0 && (
          <Group title="Working" count={working.length}>
            {working.map((task) => (
              <WorkingRow key={task.id} task={task} project={project} />
            ))}
          </Group>
        )}
      </div>
    </div>
  )
}

function Group({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  return (
    <motion.section variants={motionPresets.stagger()} initial="hidden" animate="visible">
      <div className="agents__group">
        {title}
        <span className="agents__group-count">{count}</span>
      </div>
      {children}
    </motion.section>
  )
}

function Row({ task, project, meta, children }: { task: Task; project: Project; meta?: ReactNode; children?: ReactNode }) {
  const navigate = useScop((s) => s.navigate)
  const status = project.statuses.find((s) => s.id === task.statusId)
  return (
    <motion.div variants={motionPresets.item} layout="position" className="agents__row" role="button" tabIndex={0} onClick={() => navigate({ kind: 'task', taskId: task.id })}>
      {status ? <StatusIcon category={status.category} color={status.color} /> : <span />}
      <span className="agents__key">{taskKey(project, task)}</span>
      <span className="agents__title">{task.title || 'Untitled'}</span>
      <span className="agents__meta">{meta}</span>
      {children && (
        <div className="agents__detail" onClick={(event) => event.stopPropagation()}>
          {children}
        </div>
      )}
    </motion.div>
  )
}

function WorkingRow({ task, project }: { task: Task; project: Project }) {
  const now = useNow(1000)
  const subagents = task.thread.filter((e) => e.kind === 'subagent' && e.state === 'running').length
  const started = task.agent.startedAt ? Date.parse(task.agent.startedAt) : undefined
  return (
    <Row
      task={task}
      project={project}
      meta={
        <>
          {subagents > 0 && (
            <span>
              {subagents} subagent{subagents > 1 ? 's' : ''}
            </span>
          )}
          {started && <span>{formatDuration(now - started)}</span>}
          <StopAgentButton task={task} className="agents__stop" />
        </>
      }
    >
      <AgentActivity activity={task.agent.activity} />
    </Row>
  )
}

function WaitingRow({ task, project }: { task: Task; project: Project }) {
  const [answer, setAnswer] = useState('')
  const question = questionOf(task)
  const send = () => {
    if (!answer.trim()) return
    void sendToAgent(task.id, answer.trim())
    setAnswer('')
  }
  const asked = task.thread.find((e) => e.id === question?.entryId)
  const { prompt, options, multiple } = parseQuestion(question?.text ?? 'Needs your input.', question?.choices)
  return (
    <Row
      task={task}
      project={project}
      meta={
        <>
          {asked && <span>{timeAgo(asked.createdAt)}</span>}
          {/* Paused on a permission, the agent is still alive. */}
          <StopAgentButton task={task} className="agents__stop" />
        </>
      }
    >
      <div className="agents__question">{prompt}</div>
      {question && <ChoiceList className="agents__options" id={question.entryId} options={options} multiple={multiple} onAnswer={(text) => void sendToAgent(task.id, text)} />}
      <form
        className="agents__reply"
        onSubmit={(event) => {
          event.preventDefault()
          send()
        }}
      >
        <Input placeholder={`Answer ${taskKey(project, task)}…`} value={answer} onChange={(e) => setAnswer(e.target.value)} />
        <SendButton size="md" ready={answer.trim().length > 0} label="Send answer" shortcut="enter" onSend={send} />
      </form>
    </Row>
  )
}

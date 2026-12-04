import { labelOf } from '@shared/models'
import { useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Check, ChevronRight, X } from '@/ds/icons'
import { Avatar, Morph, Spinner, ease } from '@/ds'
import { cleanSubagentResult } from '@shared/subagent-result'
import { Markdown } from './Markdown'
import type { SubagentEntry, ToolEntry } from './threadModel'
import { Collapse, Time } from './ThreadParts'
import { ToolList } from './ThreadTools'
import { formatDuration, useNow } from './time'
import './ThreadSubagent.css'

const stateLabels: Record<SubagentEntry['state'], string> = { running: 'Working', done: 'Done', error: 'Failed' }

/**
 * A subagent's work, nested under the agent that spawned it: a header row,
 * then its task, tool calls and result in a group held together by a hairline.
 */
export function SubagentBlock({ entry, tools }: { entry: SubagentEntry; tools: ToolEntry[] }) {
  const running = entry.state === 'running'
  // Its calls show while it works; once it's done its result is what matters.
  const [showTools, setShowTools] = useState(running)
  const now = useNow(1000)
  const lastAt = tools.at(-1)?.createdAt
  const elapsed = (running ? now : Date.parse(lastAt ?? entry.createdAt)) - Date.parse(entry.createdAt)

  return (
    <div className="task-subagent" data-state={entry.state}>
      <header className="task-subagent__head">
        <Avatar name={entry.agent.name} kind="subagent" size={20} live={running} />
        <span className="task-subagent__name">{entry.agent.name}</span>
        {entry.agent.model && (
          <span className="task-subagent__model" title={entry.agent.model}>
            {labelOf(entry.agent.model)}
          </span>
        )}
        <span className="task-subagent__state" data-state={entry.state}>
          {running ? <Spinner size={10} /> : entry.state === 'done' ? <Check size={11} /> : <X size={11} />}
          <Morph>{stateLabels[entry.state]}</Morph>
        </span>
        <span className="task-subagent__meta">{running ? formatDuration(elapsed) : <Time iso={entry.createdAt} />}</span>
      </header>
      <div className="task-subagent__body">
        <p className="task-subagent__task">{entry.task}</p>
        {tools.length > 0 && (
          <>
            <button type="button" className="task-subagent__toggle" aria-expanded={showTools} onClick={() => setShowTools(!showTools)}>
              <ChevronRight size={12} className="task-chevron" />
              {tools.length} {tools.length === 1 ? 'tool call' : 'tool calls'}
            </button>
            <Collapse open={showTools}>
              <ToolList tools={tools} />
            </Collapse>
          </>
        )}
        <AnimatePresence initial={false}>
          {entry.result && (
            <motion.div
              className="task-subagent__result"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              transition={{ duration: 0.22, ease: ease.out }}
            >
              <Markdown text={cleanSubagentResult(entry.result)} />
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  )
}

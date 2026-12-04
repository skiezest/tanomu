import { useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Check, ChevronRight, FilePen, FileText, GitFork, Globe, Search, Terminal, Wrench, X, type Icon } from '@/ds/icons'
import type { AgentRef } from '@shared/types'
import { Morph, Spinner, spring } from '@/ds'
import { Name } from './ThreadEntries'
import { authorName, type ToolEntry } from './threadModel'
import { Collapse, Time } from './ThreadParts'
import './ThreadTools.css'

const toolIcons: Record<string, Icon> = {
  Bash: Terminal,
  Edit: FilePen,
  MultiEdit: FilePen,
  Write: FilePen,
  Read: FileText,
  Grep: Search,
  Glob: Search,
  WebFetch: Globe,
  WebSearch: Globe,
  Task: GitFork,
}

/** Spinner while running, a check or cross once it ends; the swap springs. */
function ToolState({ state }: { state: ToolEntry['state'] }) {
  return (
    <span className="task-tool__state" data-state={state}>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={state}
          initial={{ opacity: 0, scale: 0.5 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.5 }}
          transition={spring.pop}
        >
          {state === 'running' ? <Spinner size={10} /> : state === 'done' ? <Check size={11} /> : <X size={11} />}
        </motion.span>
      </AnimatePresence>
    </span>
  )
}

/** One tool call: icon, tool name and its summary in mono. Expands to its output when it has one. */
export function ToolRow({ tool }: { tool: ToolEntry }) {
  const [open, setOpen] = useState(false)
  const Icon = toolIcons[tool.tool] ?? Wrench
  const expandable = !!tool.detail
  return (
    <div className="task-tool" data-state={tool.state}>
      <button type="button" className="task-tool__row" disabled={!expandable} onClick={() => setOpen(!open)} aria-expanded={expandable ? open : undefined}>
        <span className="task-tool__icon">
          <Icon size={12} />
        </span>
        <span className="task-tool__name">{tool.tool}</span>
        <span className="task-tool__summary">{tool.summary}</span>
        <ToolState state={tool.state} />
      </button>
      <Collapse open={open && expandable}>
        <pre className="task-tool__detail">{tool.detail}</pre>
      </Collapse>
    </div>
  )
}

/** Consecutive tool calls by one agent: a single row when alone, a collapsible "ran N tools" otherwise. */
export function ToolGroup({ agent, tools }: { agent: AgentRef; tools: ToolEntry[] }) {
  const [open, setOpen] = useState(false)
  if (tools.length === 1) {
    return (
      <div className="task-tools task-tools--single">
        <ToolRow tool={tools[0]} />
      </div>
    )
  }
  const running = tools.find((t) => t.state === 'running')
  const failed = tools.filter((t) => t.state === 'error').length
  return (
    <div className="task-tools">
      <button type="button" className="task-tools__head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="task-tools__icon">{running ? <Spinner size={10} /> : <Wrench size={12} />}</span>
        <span className="task-tools__label">
          <Name>{authorName(agent)}</Name>{' '}
          {running ? (
            <span className="task-tools__live">
              <Morph>{running.summary}</Morph>
            </span>
          ) : (
            <>
              ran {tools.length} tools{failed > 0 && <span className="task-tools__failed"> · {failed} failed</span>}
            </>
          )}
        </span>
        <span className="task-activity__dot">·</span>
        <Time iso={tools[0].createdAt} />
        <ChevronRight size={12} className="task-chevron" />
      </button>
      <Collapse open={open}>
        <ToolList tools={tools} />
      </Collapse>
    </div>
  )
}

export function ToolList({ tools }: { tools: ToolEntry[] }) {
  return (
    <div className="task-tools__list">
      {tools.map((tool) => (
        <ToolRow key={tool.id} tool={tool} />
      ))}
    </div>
  )
}

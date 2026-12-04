import { useState } from 'react'
import { ChevronRight, Layers } from '@/ds/icons'
import { Morph, Spinner } from '@/ds'
import { Markdown } from './Markdown'
import { ActivityRow, EventEntry } from './ThreadEntries'
import { SubagentBlock } from './ThreadSubagent'
import { ToolGroup } from './ThreadTools'
import { Collapse, Time } from './ThreadParts'
import { summarizeWork } from './feed'
import type { ThreadItem } from './threadModel'
import { formatDuration, useNow } from './time'
import './ThreadWork.css'

/**
 * A stretch of agent work folded into one row: how long it took and what it did.
 * Open, it lists the agent's notes with the tool calls and subagents under them.
 */
export function WorkBlock({ items, live }: { items: ThreadItem[]; live: boolean }) {
  const [open, setOpen] = useState(false)
  const summary = summarizeWork(items)
  const now = useNow(live ? 1000 : 30_000)
  const working = live || summary.running
  const elapsed = (working ? now : Date.parse(summary.endedAt)) - Date.parse(summary.startedAt)

  return (
    <div className="task-work" data-live={working || undefined}>
      <button type="button" className="task-work__head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="task-work__icon">{working ? <Spinner size={10} /> : <Layers size={12} />}</span>
        <span className="task-work__label">
          {working ? (
            <span className="task-work__lead task-work__lead--live">
              <Morph>{summary.current ?? 'Working'}</Morph>
            </span>
          ) : (
            <span className="task-work__lead">Worked for {formatDuration(elapsed)}</span>
          )}
          {/* While it works the lead already names the step; the tally is for the finished row. */}
          {!working && summary.parts.length > 0 && <span className="task-work__parts">{summary.parts.join(', ')}</span>}
          {summary.failed > 0 && <span className="task-work__failed">{summary.failed} failed</span>}
        </span>
        <span className="task-work__meta">{working ? formatDuration(elapsed) : <Time iso={summary.endedAt} />}</span>
        <ChevronRight size={12} className="task-chevron" />
      </button>
      <Collapse open={open}>
        <div className="task-work__body">
          {items.map((item) => (
            <WorkStep key={item.key} item={item} />
          ))}
        </div>
      </Collapse>
    </div>
  )
}

function WorkStep({ item }: { item: ThreadItem }) {
  if (item.type === 'tools') return <ToolGroup agent={item.agent} tools={item.tools} />
  if (item.type === 'subagent') return <SubagentBlock entry={item.entry} tools={item.tools} />
  const { entry } = item
  switch (entry.kind) {
    case 'message':
      return (
        <ActivityRow icon={<span className="task-work__note-dot" />} className="task-work__note">
          <Markdown text={entry.text} inline />
        </ActivityRow>
      )
    case 'event':
      return <EventEntry entry={entry} />
    default:
      return null
  }
}

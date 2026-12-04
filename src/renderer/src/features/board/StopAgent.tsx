import { canStop } from '@shared/agent-stop'
import type { Task } from '@shared/types'
import { Button, IconButton, Tooltip, cx } from '@/ds'
import { Square } from '@/ds/icons'
import { stopAgent } from './agentActions'
import './StopAgent.css'

/** ⌘. stops the open task's agent (or the focused card's), from anywhere: see app/commands.ts. */
export const STOP_AGENT_BINDING = 'mod+.'

/** Keeps a press on Stop from starting a drag of the card underneath it; the click itself stops propagating below. */
const contain = { onPointerDown: (event: React.PointerEvent) => event.stopPropagation() }

/**
 * Stop for a task's agent, shown whenever `canStop` says an agent is alive or on its way and nowhere else.
 * `icon` is the quiet square for cards and rows; `label` the full button for the task page.
 */
export function StopAgentButton({ task, kind = 'icon', className }: { task: Task; kind?: 'icon' | 'label'; className?: string }) {
  if (!canStop(task.agent)) return null
  const stop = (event: React.MouseEvent) => {
    event.stopPropagation()
    void stopAgent(task.id)
  }
  return (
    <Tooltip label="Stop agent" shortcut={STOP_AGENT_BINDING}>
      {kind === 'icon' ? (
        <IconButton className={cx('stop-agent', className)} size="sm" icon={<Square />} label="Stop agent" {...contain} onClick={stop} />
      ) : (
        <Button className={cx('stop-agent', 'stop-agent--label', className)} size="sm" variant="secondary" icon={<Square />} {...contain} onClick={stop}>
          Stop
        </Button>
      )}
    </Tooltip>
  )
}

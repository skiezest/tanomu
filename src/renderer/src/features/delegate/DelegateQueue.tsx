import type { QueuedMessage } from '@shared/queue'
import type { ID } from '@shared/types'
import { QueuedMessages } from '@/features/board/QueuedMessages'
import { delegateQueueKey } from '@/features/board/queue'
import { isPanel } from '@/state/owner'
import { useScop } from '@/state/store'
import { isDelegateStopped, sendDelegateQueuedNow } from './delegate'

const NONE: QueuedMessage[] = []

/** The messages you queued for a project's Delegate while it worked, as bubbles under the conversation. */
export function DelegateQueue({ projectId, busy }: { projectId: ID; busy: boolean }) {
  const queue = useScop((s) => s.projects.find((p) => p.id === projectId)?.delegateQueue ?? NONE)
  // Stopping or sending changes `busy`, so reading the stopped flag as we render stays current. The menu
  // bar panel doesn't deliver (the main window does), so a queue it still shows once the turn is over is held.
  const status = busy ? 'working' : isPanel || isDelegateStopped(projectId) ? 'stopped' : 'ready'
  return <QueuedMessages className="queued--bubbles" queueKey={delegateQueueKey(projectId)} messages={queue} agent="the Delegate" status={status} onSendNow={(id) => void sendDelegateQueuedNow(projectId, id)} />
}

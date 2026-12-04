import { Morph, cx } from '@/ds'
import './AgentPulse.css'

/** A breathing dot: the agent is working right now. */
export function PulseDot({ className }: { className?: string }) {
  return <span className={cx('board-pulse', className)} aria-hidden />
}

/** The live line of a running agent: pulsing dot and its current step, morphing as it changes. */
export function AgentActivity({ activity, className }: { activity?: string; className?: string }) {
  return (
    <span className={cx('board-activity', className)} role="status">
      <PulseDot />
      <span className="board-activity__text">
        <Morph>{activity || 'Working'}</Morph>
      </span>
    </span>
  )
}

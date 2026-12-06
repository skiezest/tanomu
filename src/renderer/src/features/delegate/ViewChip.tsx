import { FileText, Plus, Waypoints, X } from '@/ds/icons'
import { Tooltip, cx } from '@/ds'
import { leaveOut, putBack, useLeftOutOf, type ViewContext } from './context'
import './ViewChip.css'

/**
 * The chip at the top of the Delegate's message box: what you have open, which goes with your message so
 * "this note" means it. × leaves it out of the next message (dashed, with + to bring it back).
 */
export function ViewChip({ context }: { context: ViewContext }) {
  const leftOut = useLeftOutOf(context.key)
  const Icon = context.kind === 'map' ? Waypoints : FileText
  const name = context.detail ? `${context.label} · ${context.detail}` : context.label
  return (
    <div className={cx('delegate-view-chip', leftOut && 'delegate-view-chip--out')}>
      <Icon size={12} className="delegate-view-chip__icon" />
      <span className="delegate-view-chip__label">{context.label}</span>
      {context.detail && <span className="delegate-view-chip__detail">{context.detail}</span>}
      <Tooltip label={leftOut ? 'Include in this message' : 'Leave out of this message'}>
        <button
          type="button"
          className="delegate-view-chip__toggle"
          aria-label={leftOut ? `Include ${name} in this message` : `Leave ${name} out of this message`}
          onClick={() => (leftOut ? putBack() : leaveOut(context.key))}
        >
          {leftOut ? <Plus size={11} /> : <X size={11} />}
        </button>
      </Tooltip>
    </div>
  )
}

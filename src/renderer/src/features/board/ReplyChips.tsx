import type { ReactNode } from 'react'
import { cx } from '@/ds'
import './ReplyChips.css'

/** Clicks on a chip act on the chip only: they never open the card or start a drag. */
const contain = { onPointerDown: (e: { stopPropagation(): void }) => e.stopPropagation() }

interface ReplyChipProps {
  /** The key that does the same thing on the board: "1", "A". */
  keyHint?: string
  icon?: ReactNode
  primary?: boolean
  title?: string
  onClick: () => void
  children: ReactNode
}

/** A compact action on a card or question: an icon, a label, and the key that does the same. */
export function ReplyChip({ keyHint, icon, primary, title, onClick, children }: ReplyChipProps) {
  return (
    <button
      type="button"
      className={cx('reply-chip', primary && 'reply-chip--primary')}
      title={title}
      {...contain}
      onClick={(event) => {
        event.stopPropagation()
        onClick()
      }}
    >
      {icon && <span className="reply-chip__icon">{icon}</span>}
      <span className="reply-chip__label">{children}</span>
      {keyHint && <kbd className="reply-chip__key">{keyHint}</kbd>}
    </button>
  )
}

export function ReplyChips({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx('reply-chips', className)}>{children}</div>
}

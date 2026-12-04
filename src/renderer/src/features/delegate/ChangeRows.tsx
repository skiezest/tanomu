import { useEffect, useRef, type ReactNode } from 'react'
import { motion } from 'motion/react'
import { Check, CircleDashed, Undo2, X } from '@/ds/icons'
import type { DelegateChange, ID } from '@shared/types'
import { Button, Kbd, cx, ease } from '@/ds'
import { canConfirm, canUndo, cancelChange, confirmChange, undoChange } from './changes'
import './ChangeRows.css'

/**
 * What the Delegate changed, one quiet row each: a check and what changed, with
 * Undo while it can still be undone. A destructive change waits as a confirm
 * row; ↵ applies it, Esc drops it.
 */
export function ChangeRows({ messageId, changes, autoFocus }: { messageId: ID; changes: DelegateChange[]; autoFocus: boolean }) {
  return (
    <ul className="delegate-changes" aria-label="Changes">
      {changes.map((change) =>
        change.state === 'pending' && canConfirm(change.id) ? (
          <ConfirmRow key={change.id} messageId={messageId} change={change} autoFocus={autoFocus} />
        ) : (
          <ChangeRow key={change.id} messageId={messageId} change={change} />
        ),
      )}
    </ul>
  )
}

function ChangeRow({ messageId, change }: { messageId: ID; change: DelegateChange }) {
  const undoable = change.state === 'applied' && canUndo(change.id)
  const muted = change.state !== 'applied'
  return (
    <motion.li
      className={cx('delegate-change', muted && 'delegate-change--muted')}
      initial={{ opacity: 0, y: 3 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, ease: ease.out }}
    >
      <span className="delegate-change__icon">{icons[change.state]}</span>
      <span className="delegate-change__summary" title={change.summary}>
        {change.summary}
      </span>
      {undoable ? (
        <button type="button" className="delegate-change__undo" onClick={() => undoChange(messageId, change.id)}>
          <Undo2 size={12} />
          Undo
        </button>
      ) : (
        muted && <span className="delegate-change__state">{stateLabel(change)}</span>
      )}
    </motion.li>
  )
}

function ConfirmRow({ messageId, change, autoFocus }: { messageId: ID; change: DelegateChange; autoFocus: boolean }) {
  const confirmButton = useRef<HTMLButtonElement>(null)
  // Fresh confirmations take the keyboard, unless you're already typing your next message.
  useEffect(() => {
    if (autoFocus && !composer()?.value.trim()) confirmButton.current?.focus({ preventScroll: true })
  }, [autoFocus])

  const cancel = () => {
    cancelChange(messageId, change.id)
    composer()?.focus()
  }

  return (
    <motion.li
      className="delegate-change delegate-change--confirm"
      initial={{ opacity: 0, y: 3 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, ease: ease.out }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return
        event.preventDefault()
        event.stopPropagation()
        cancel()
      }}
    >
      <span className="delegate-change__ask">
        <span className="delegate-change__icon">{icons.pending}</span>
        <span className="delegate-change__summary">{change.summary}?</span>
      </span>
      <span className="delegate-change__actions">
        <Button size="sm" variant="ghost" onClick={cancel}>
          Cancel <Kbd>esc</Kbd>
        </Button>
        <Button
          ref={confirmButton}
          size="sm"
          variant="primary"
          onClick={() => {
            void confirmChange(messageId, change.id)
            // Keep the keyboard in the Delegate, so ⌘Z can take it back.
            composer()?.focus()
          }}
        >
          Confirm <Kbd>↵</Kbd>
        </Button>
      </span>
    </motion.li>
  )
}

const icons: Record<DelegateChange['state'], ReactNode> = {
  applied: <Check size={12} />,
  undone: <Undo2 size={12} />,
  pending: <CircleDashed size={12} />,
  cancelled: <X size={12} />,
}

function stateLabel(change: DelegateChange): string {
  if (change.state === 'undone') return 'Undone'
  if (change.state === 'cancelled') return 'Cancelled'
  // A confirm row from before a reload: its action is gone with the old session.
  return change.state === 'pending' ? 'Expired' : ''
}

const composer = () => document.querySelector<HTMLTextAreaElement>('.delegate-composer__input')

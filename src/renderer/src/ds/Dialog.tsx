import { useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'motion/react'
import { fade, rise } from './motion'
import { useDismiss } from './useDismiss'
import { cx } from './cx'
import './Dialog.css'

interface DialogProps {
  open: boolean
  onClose: () => void
  size?: 'sm' | 'md' | 'lg'
  label: string
  children: ReactNode
}

export function Dialog({ open, onClose, size = 'md', label, children }: DialogProps) {
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div className="ds-dialog-scrim" variants={fade} initial="hidden" animate="visible" exit="exit">
          <DialogSurface onClose={onClose} size={size} label={label}>
            {children}
          </DialogSurface>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  )
}

function DialogSurface({ onClose, size, label, children }: Omit<DialogProps, 'open'>) {
  const ref = useRef<HTMLDivElement>(null)
  useDismiss(ref, onClose)
  return (
    <motion.div ref={ref} role="dialog" aria-modal aria-label={label} className={cx('ds-dialog', `ds-dialog--${size}`)} variants={rise}>
      {children}
    </motion.div>
  )
}

export const DialogHeader = ({ children }: { children: ReactNode }) => <div className="ds-dialog__header">{children}</div>
export const DialogBody = ({ children }: { children: ReactNode }) => <div className="ds-dialog__body">{children}</div>
export const DialogFooter = ({ children }: { children: ReactNode }) => <div className="ds-dialog__footer">{children}</div>

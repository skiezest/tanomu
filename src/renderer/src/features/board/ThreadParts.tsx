import type { ReactNode } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { ease } from '@/ds'
import { fullDate, timeAgo, useNow } from './time'

/** A relative timestamp that stays current; the full date is on hover. */
export function Time({ iso }: { iso: string }) {
  const now = useNow()
  return (
    <time className="task-time" dateTime={iso} title={fullDate(iso)}>
      {timeAgo(iso, now)}
    </time>
  )
}

/** Height-animated disclosure. */
export function Collapse({ open, children }: { open: boolean; children: ReactNode }) {
  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.div
          className="task-collapse"
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: 'auto', opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={{ duration: 0.2, ease: ease.out }}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  )
}

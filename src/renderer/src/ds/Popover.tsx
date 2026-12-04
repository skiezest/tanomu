import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion, useIsPresent, useReducedMotion } from 'motion/react'
import { pop, type PopFrom } from './motion'
import { useDismiss } from './useDismiss'
import { cx } from './cx'
import { place, type Placement } from './place'
import './Popover.css'

export type { Placement }

interface PopoverProps {
  open: boolean
  onClose: () => void
  anchor: RefObject<HTMLElement | null>
  placement?: Placement
  className?: string
  /** Keeps to its anchor while open, as the anchor moves (a board column reordered or scrolled sideways). */
  follow?: boolean
  children: ReactNode
}

/**
 * A floating surface anchored to an element. Flips to stay on screen, closes on
 * outside click or Escape, and animates from the side it opens on.
 */
export function Popover({ open, onClose, anchor, placement = 'bottom-start', className, follow, children }: PopoverProps) {
  return createPortal(
    <AnimatePresence>
      {open && (
        <PopoverSurface onClose={onClose} anchor={anchor} placement={placement} className={className} follow={follow}>
          {children}
        </PopoverSurface>
      )}
    </AnimatePresence>,
    document.body,
  )
}

function PopoverSurface({ onClose, anchor, placement, className, follow, children }: Omit<PopoverProps, 'open'> & { placement: Placement }) {
  const ref = useRef<HTMLDivElement>(null)
  const [position, setPosition] = useState<{ top: number; left: number; origin: string } | null>(null)
  useDismiss(ref, onClose, anchor)
  // Beside its anchor and level with its bottom (the window's bottom-left corner), it rises like one opening above.
  const from: PopFrom = { above: placement.startsWith('top') || placement === 'right-end', still: useReducedMotion() ?? false }

  // Closing hands focus back to where it was: the button that opened it, or the field you were
  // typing in when a shortcut did. Not when you have since put focus somewhere else. Read while
  // rendering, before the contents (a menu's list or filter field) take focus on mount; given
  // back as the exit starts, so keys don't land in a surface that is fading out.
  const [before] = useState(() => document.activeElement)
  const present = useIsPresent()
  useEffect(() => {
    if (present) return
    const now = document.activeElement
    const lost = !now || now === document.body || !!ref.current?.contains(now)
    if (lost && before instanceof HTMLElement && before !== document.body && before.isConnected) before.focus({ preventScroll: true })
  }, [present, before])

  useLayoutEffect(() => {
    const anchorEl = anchor.current
    const surface = ref.current
    if (!anchorEl || !surface) return
    // The layout size, not the bounding box: the surface is still scaled down for its entrance here,
    // and measuring that would push an end-aligned menu past its trigger's edge.
    const at = (rect: DOMRect) =>
      place(rect, { width: surface.offsetWidth, height: surface.offsetHeight }, placement, { width: window.innerWidth, height: window.innerHeight })
    let last = anchorEl.getBoundingClientRect()
    setPosition(at(last))
    if (!follow) return
    let frame = requestAnimationFrame(function track() {
      const rect = anchorEl.getBoundingClientRect()
      if (anchorEl.isConnected && (rect.left !== last.left || rect.top !== last.top || rect.width !== last.width)) {
        last = rect
        setPosition(at(rect))
      }
      frame = requestAnimationFrame(track)
    })
    return () => cancelAnimationFrame(frame)
  }, [anchor, placement, follow])

  return (
    <motion.div
      ref={ref}
      role="dialog"
      className={cx('ds-popover', className)}
      style={{
        top: position?.top ?? -9999,
        left: position?.left ?? -9999,
        ['--popover-origin' as string]: position?.origin,
      }}
      variants={pop}
      custom={from}
      initial="hidden"
      animate="visible"
      exit="exit"
    >
      {children}
    </motion.div>
  )
}

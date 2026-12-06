import { cloneElement, useRef, useState, type ReactElement } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'motion/react'
import { Shortcut } from './Kbd'
import './Tooltip.css'

interface TooltipProps {
  label: string
  shortcut?: string
  side?: 'top' | 'bottom' | 'right' | 'left'
  /** Stays hidden, e.g. while the popover its button opened is showing the same thing. */
  disabled?: boolean
  children: ReactElement<{ onPointerEnter?: (e: React.PointerEvent) => void; onPointerLeave?: (e: React.PointerEvent) => void; ref?: unknown }>
}

/** Delayed hover label with an optional shortcut, like Linear's. */
export function Tooltip({ label, shortcut, side = 'bottom', disabled, children }: TooltipProps) {
  const [rect, setRect] = useState<DOMRect | null>(null)
  const timer = useRef<number>(undefined)

  const show = (event: React.PointerEvent) => {
    const target = event.currentTarget as HTMLElement
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setRect(target.getBoundingClientRect()), 450)
  }
  const hide = () => {
    window.clearTimeout(timer.current)
    setRect(null)
  }

  const shown = disabled ? null : rect
  const style = shown ? position(shown, side) : undefined
  return (
    <>
      {cloneElement(children, { onPointerEnter: show, onPointerLeave: hide })}
      {createPortal(
        <AnimatePresence>
          {shown && (
            <motion.div
              ref={keepInWindow}
              className="ds-tooltip"
              style={style}
              initial={{ opacity: 0, y: side === 'top' ? 2 : -2 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.12 }}
            >
              {label}
              {shortcut && <Shortcut binding={shortcut} />}
            </motion.div>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </>
  )
}

/** Space a tooltip keeps from the window's sides. */
const EDGE = 8

/** Centred on its control, a tooltip near the window's side would run past it; this slides it back in. */
function keepInWindow(el: HTMLDivElement | null) {
  if (!el) return
  el.style.marginLeft = ''
  const { left, right } = el.getBoundingClientRect()
  const shift = Math.max(EDGE - left, Math.min(0, window.innerWidth - EDGE - right))
  if (shift) el.style.marginLeft = `${shift}px`
}

function position(rect: DOMRect, side: 'top' | 'bottom' | 'right' | 'left'): React.CSSProperties {
  if (side === 'left') return { left: rect.left - 6, top: rect.top + rect.height / 2, translate: '-100% -50%' }
  if (side === 'right') return { left: rect.right + 6, top: rect.top + rect.height / 2, translate: '0 -50%' }
  if (side === 'top') return { left: rect.left + rect.width / 2, top: rect.top - 6, translate: '-50% -100%' }
  return { left: rect.left + rect.width / 2, top: rect.bottom + 6, translate: '-50% 0' }
}

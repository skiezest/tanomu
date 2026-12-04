import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import { cx } from './cx'
import { closePeek } from './useNarrow'
import './Peek.css'

interface PeekProps {
  /** The pane's id in usePanes; its toggle carries `data-peek-toggle={id}` so clicking it isn't a click outside. */
  id: string
  side?: 'left' | 'right'
  /** What VoiceOver calls the sheet. */
  label: string
  className?: string
  style?: CSSProperties
  children: ReactNode
}

/**
 * A side pane opened over the content because its view is too narrow to hold it beside it
 * (see narrow.ts). It slides in from its side and closes on Escape, a click outside, or its
 * toggle; the keyboard moves into it and goes back where it was when it closes.
 */
export function Peek({ id, side = 'right', label, className, style, children }: PeekProps) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    // The keyboard moves in, unless something inside already took it (a picker opened along with the sheet).
    if (!ref.current?.contains(before) && !before?.closest('.ds-popover')) ref.current?.focus({ preventScroll: true })
    const onPointerDown = (event: PointerEvent) => {
      // The mouse's Back and Forward buttons aren't clicks outside.
      if (event.button === 3 || event.button === 4) return
      const target = event.target as Element
      if (ref.current?.contains(target)) return
      // Its own toggle flips it, and a menu or dialog opened from inside belongs to it.
      if (target.closest?.(`[data-peek-toggle="${id}"], .ds-popover, .ds-dialog-scrim`)) return
      closePeek(id)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      // A menu or dialog over the sheet takes its own Escape first.
      if (document.querySelector('.ds-popover, .ds-dialog-scrim')) return
      event.stopImmediatePropagation()
      event.preventDefault()
      closePeek(id)
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown, true)
      const lost = !document.activeElement || document.activeElement === document.body || ref.current?.contains(document.activeElement)
      if (lost && before?.isConnected) before.focus({ preventScroll: true })
    }
  }, [id])

  return (
    <div ref={ref} className={cx('ds-peek', `ds-peek--${side}`, className)} style={style} role="complementary" aria-label={label} tabIndex={-1}>
      {children}
    </div>
  )
}

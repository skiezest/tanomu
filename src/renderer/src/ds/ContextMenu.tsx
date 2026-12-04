import { useRef } from 'react'
import { createPortal } from 'react-dom'
import { Menu, type MenuItem } from './Menu'

export interface ContextMenuPoint {
  x: number
  y: number
}

/**
 * A right-click menu: opens where the pointer is (or under the element for ⇧F10 and the menu key), with no filter
 * field, like a Mac's. Arrows, Enter and Escape work as in any menu. `at` undefined closes it.
 */
export function ContextMenu<T extends string>({ at, onClose, items, onSelect, label }: { at: ContextMenuPoint | undefined; onClose: () => void; items: MenuItem<T>[]; onSelect: (value: T) => void; label: string }) {
  const point = useRef<HTMLSpanElement>(null)
  return (
    <>
      {at && createPortal(<span ref={point} className="ds-context-point" style={{ left: at.x, top: at.y }} aria-hidden />, document.body)}
      <Menu open={!!at} onClose={onClose} anchor={point} placement="bottom-start" items={items} onSelect={onSelect} searchable={false} placeholder={label} />
    </>
  )
}

/** Where a context menu opens for this event: the pointer, or the target's corner when the keyboard asked for it. */
export function contextPoint(event: React.MouseEvent): ContextMenuPoint {
  if (event.clientX || event.clientY) return { x: event.clientX, y: event.clientY }
  return cornerOf(event.currentTarget as Element)
}

/** Just inside an element's top-left corner: where its menu opens from the keyboard (⇧F10, the menu key). */
export function cornerOf(element: Element): ContextMenuPoint {
  const rect = element.getBoundingClientRect()
  const inset = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--space-5')) || 0
  return { x: rect.left + inset, y: rect.top + inset }
}

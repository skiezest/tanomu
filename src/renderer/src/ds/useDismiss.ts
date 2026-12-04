import { useEffect, type RefObject } from 'react'

/** Calls `onDismiss` on Escape or a pointer down outside `ref` (and `ignore`). */
export function useDismiss(ref: RefObject<HTMLElement | null>, onDismiss: () => void, ignore?: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      // The mouse's Back and Forward buttons (3 and 4) aren't clicks outside.
      if (event.button === 3 || event.button === 4) return
      const target = event.target as Node
      if (ref.current?.contains(target) || ignore?.current?.contains(target)) return
      // A popover opened from inside this layer is part of it.
      const insidePopover = (target as Element).closest?.('.ds-popover')
      if (insidePopover && !ref.current?.classList.contains('ds-popover')) return
      onDismiss()
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      // Only the topmost layer (the last one registered) handles Escape.
      event.stopImmediatePropagation()
      event.preventDefault()
      onDismiss()
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown, true)
    }
  }, [ref, onDismiss, ignore])
}

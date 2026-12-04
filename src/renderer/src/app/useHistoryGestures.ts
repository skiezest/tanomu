import { useEffect } from 'react'
import { bridge } from '@/bridge'
import { isTypingTarget } from '@/ds'
import { canGo, useScop } from '@/state/store'
import { losesText, sideButton, trackSwipe, type Direction, type Swipe } from './gestures'

/**
 * The mouse's Back and Forward buttons and the trackpad's swipes step through the views
 * you visited on the current page, like a browser's history (⌘[ and ⌘] do the same from the keyboard).
 */
export function useHistoryGestures() {
  useEffect(() => {
    // The side buttons aren't clicks: they keep focus and the selection where they are.
    const onMouseDown = (event: MouseEvent) => {
      if (sideButton(event.button)) event.preventDefault()
    }
    const onMouseUp = (event: MouseEvent) => {
      const direction = sideButton(event.button)
      if (!direction) return
      // Also keeps Chromium from stepping through the page's own history.
      event.preventDefault()
      go(direction)
    }
    // Capturing, so a component that stops a click from bubbling doesn't swallow the buttons with it.
    window.addEventListener('mousedown', onMouseDown, true)
    window.addEventListener('mouseup', onMouseUp, true)
    const offSwipe = bridge.gestures.onSwipe(go)
    return () => {
      window.removeEventListener('mousedown', onMouseDown, true)
      window.removeEventListener('mouseup', onMouseUp, true)
      offSwipe()
    }
  }, [])

  // Two-finger swipes follow the system's Swipe between pages setting, read again whenever the window comes back.
  useEffect(() => {
    let swipe: Swipe | undefined
    let listening = false
    const onWheel = (event: WheelEvent) => {
      // A pinch, or something that takes the wheel for itself: the graph, the Lightbox, a Stage you control.
      if (event.ctrlKey || event.defaultPrevented || (event.target as Element).closest?.('[role="application"]')) {
        swipe = undefined
        return
      }
      const moved = trackSwipe(swipe, { at: event.timeStamp, dx: event.deltaX, dy: event.deltaY, scrolls: (way) => canScrollSideways(event.target, way) })
      swipe = moved.swipe
      if (moved.go) go(moved.go)
    }
    const listen = (on: boolean) => {
      if (on === listening) return
      listening = on
      if (on) window.addEventListener('wheel', onWheel, { passive: true })
      else window.removeEventListener('wheel', onWheel)
    }
    let current = true
    const check = () =>
      void bridge.gestures.swipeFromScroll().then(
        (on) => current && listen(on),
        () => undefined,
      )
    check()
    window.addEventListener('focus', check)
    return () => {
      current = false
      window.removeEventListener('focus', check)
      listen(false)
    }
  }, [])
}

/**
 * Back or forward from a gesture. Nothing happens with a dialog open, with nowhere to go, or
 * when the focused field holds text that would be lost: fields marked data-keeps-text are safe,
 * and they are blurred first so the ones that save on blur save while they're still there.
 */
function go(direction: Direction) {
  const state = useScop.getState()
  if (document.querySelector('[aria-modal="true"]') || !canGo(state, direction)) return
  const active = document.activeElement
  if (active instanceof HTMLElement && isTypingTarget(active)) {
    if (losesText(fieldOf(active))) return
    active.blur()
  }
  if (direction === 'back') state.goBack()
  else state.goForward()
}

function fieldOf(element: HTMLElement) {
  const keeps = !!element.closest('[data-keeps-text]')
  if (element instanceof HTMLInputElement) return { kind: 'input' as const, type: element.type, text: element.value, keeps }
  if (element instanceof HTMLTextAreaElement) return { kind: 'textarea' as const, text: element.value, keeps }
  if (element instanceof HTMLSelectElement) return { kind: 'select' as const, text: element.value, keeps }
  return { kind: 'editable' as const, text: element.textContent ?? '', keeps }
}

/** Whether the element under the pointer, or one around it, can still scroll sideways that way. */
function canScrollSideways(target: EventTarget | null, way: 'left' | 'right'): boolean {
  for (let el = target instanceof Element ? target : null; el; el = el.parentElement) {
    if (el.scrollWidth <= el.clientWidth + 1) continue
    const overflow = getComputedStyle(el).overflowX
    if (overflow !== 'auto' && overflow !== 'scroll') continue
    if (way === 'left' ? el.scrollLeft > 0 : el.scrollLeft + el.clientWidth < el.scrollWidth - 1) return true
  }
  return false
}

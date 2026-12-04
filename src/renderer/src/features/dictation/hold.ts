import { activePlayer } from '@/features/video/players'
import { startHeldDictation, stopHeldDictation } from './session'

/** How long a key must stay down before it counts as holding to talk, so a tap stays a tap. */
const HOLD_MS = 220

type HoldKey = 'Space' | 'AltRight'

let pending: { code: HoldKey; timer: number } | undefined
let holding: HoldKey | undefined

/** Space only talks when it wouldn't type or press anything, or play a video that has the keyboard. */
function spaceIsFree(): boolean {
  if (activePlayer()) return false
  const el = document.activeElement
  if (!el || el === document.body) return true
  if (el instanceof HTMLElement && el.isContentEditable) return false
  return !el.closest('input, textarea, select, button, a[href], [role="button"], [role="option"], [role="menuitem"], [role="checkbox"], [role="switch"], [role="tab"]')
}

function cancelPending() {
  if (pending) window.clearTimeout(pending.timer)
  pending = undefined
}

function release() {
  cancelPending()
  if (!holding) return
  holding = undefined
  stopHeldDictation()
}

function onKeyDown(event: KeyboardEvent) {
  if (holding) {
    // Key repeat while talking must not type into the field dictation just focused.
    if (event.code === holding) {
      event.preventDefault()
      event.stopImmediatePropagation()
    }
    return
  }
  if (pending) {
    if (event.code === pending.code) {
      if (pending.code === 'Space') event.preventDefault()
      return
    }
    // Another key while waiting: it's a chord (⌥E, ⌥←…), not a hold.
    return cancelPending()
  }
  if (event.repeat) return
  const bare = !event.metaKey && !event.ctrlKey && !event.shiftKey
  let code: HoldKey | undefined
  if (event.code === 'Space' && bare && !event.altKey && spaceIsFree()) code = 'Space'
  else if (event.code === 'AltRight' && bare) code = 'AltRight'
  if (!code) return
  if (code === 'Space') event.preventDefault()
  pending = {
    code,
    timer: window.setTimeout(() => {
      pending = undefined
      if (startHeldDictation()) holding = code
    }, HOLD_MS),
  }
}

function onKeyUp(event: KeyboardEvent) {
  const code = holding ?? pending?.code
  if (event.code !== code) return
  if (code === 'Space') event.preventDefault()
  release()
}

/** Hold Space (when focus isn't on something Space would type into or press) or right Option to talk; let go to stop. */
export function installHoldToTalk(): () => void {
  window.addEventListener('keydown', onKeyDown, true)
  window.addEventListener('keyup', onKeyUp, true)
  window.addEventListener('blur', release)
  return () => {
    release()
    window.removeEventListener('keydown', onKeyDown, true)
    window.removeEventListener('keyup', onKeyUp, true)
    window.removeEventListener('blur', release)
  }
}

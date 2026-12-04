import { DEMO_STORAGE_KEY, demoInAppWindow } from './mode'

/** Throws away what was done in the demo and starts it again from the seeded workspace. */
export function resetDemo() {
  try {
    localStorage.removeItem(DEMO_STORAGE_KEY)
  } catch {
    // Storage unavailable: nothing was kept, so a reload is already a reset.
  }
  window.location.reload()
}

/** The desktop app's demo window closes; the browser goes back to the regular preview. */
export function leaveDemo() {
  if (demoInAppWindow) window.close()
  else window.location.assign(window.location.pathname)
}

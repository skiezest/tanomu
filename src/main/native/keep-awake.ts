import { powerSaveBlocker } from 'electron'

const CHECK_EVERY_MS = 15_000

/**
 * Keeps the Mac from going to sleep on its own while agents are working: you delegate a
 * task and walk away, and an idle Mac would otherwise sleep a few minutes later and stop
 * the work half way. The display may still sleep, and closing the lid still sleeps the Mac.
 * Returns a function that stops watching.
 */
export function keepAwakeWhile(busy: () => boolean): () => void {
  let blocker: number | undefined
  const release = () => {
    if (blocker !== undefined) powerSaveBlocker.stop(blocker)
    blocker = undefined
  }
  const check = () => {
    if (!busy()) release()
    else blocker ??= powerSaveBlocker.start('prevent-app-suspension')
  }
  const timer = setInterval(check, CHECK_EVERY_MS)
  timer.unref()
  return () => {
    clearInterval(timer)
    release()
  }
}

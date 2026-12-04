import type { ScopBridge } from '@shared/bridge'
import { isOpenableUrl, type FixProgress, type FixResult } from '@shared/fixes'

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))

/**
 * One-click fixes in the browser build: nothing to sign in to or install, so each one acts it out
 * (GitHub's one-time code included) and succeeds, so the buttons can be tried. Pages really open.
 */
export function createWebFixes(): ScopBridge['fixes'] {
  const listeners = new Set<(progress: FixProgress) => void>()
  return {
    async run(fix): Promise<FixResult> {
      if (fix.kind === 'open') {
        if (!isOpenableUrl(fix.url)) return { outcome: 'failed', message: 'Tanomu only opens web pages and the App Store.' }
        window.open(fix.url, '_blank', 'noopener')
        return { outcome: 'opened' }
      }
      if (fix.kind === 'github-sign-in') {
        await wait(600)
        for (const listener of listeners) listener({ kind: fix.kind, text: 'Paste 1BF4-CE57 on GitHub (copied)' })
      }
      await wait(1800)
      return { outcome: 'done' }
    },
    onProgress(listener) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
  }
}

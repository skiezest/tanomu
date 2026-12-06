import { useEffect } from 'react'
import { bridge } from '@/bridge'
import { applyEvalEvent, settleInterrupted } from './actions'

/**
 * Listens for eval runs' progress, for the window that owns the workspace. On mount, runs saved as running that the
 * machine no longer has (Tanomu quit, or the window reloaded and the browser build lost them) are marked stopped.
 */
export function useEvalEvents(): void {
  useEffect(() => {
    const off = bridge.evals.onEvent(applyEvalEvent)
    void bridge.evals.running().then(settleInterrupted, () => undefined)
    return off
  }, [])
}

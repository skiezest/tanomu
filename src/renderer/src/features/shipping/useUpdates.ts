import { create } from 'zustand'
import type { UpdateStatus } from '@shared/release'
import { toast } from '@/ds'
import { bridge } from '@/bridge'

/** The app's update status, live. Undefined until main answers; kept current by UpdatePrompt. */
export const useUpdates = create<{ status?: UpdateStatus }>(() => ({}))

/** The update status as a hook, for Settings › About. */
export function useUpdateStatus(): UpdateStatus | undefined {
  return useUpdates((s) => s.status)
}

export const setUpdateStatus = (status: UpdateStatus) => useUpdates.setState({ status })
const kind = () => useUpdates.getState().status?.state.kind

/** A downloaded update waits for Restart to update. */
export const canRestartToUpdate = () => kind() === 'ready'
/** Restart to update is waiting for running agents to finish. */
export const isWaitingToUpdate = () => kind() === 'waiting'

const failed = (title: string) => (error: unknown) => void toast({ title, body: error instanceof Error ? error.message : String(error) })

/** Restart to update: restarts once no agent is mid-run; `now` skips that wait (agents resume after the restart). */
export const restartToUpdate = (now = false) => void bridge.release.installUpdate(now).then(setUpdateStatus, failed('Couldn’t restart to update'))
export const cancelUpdateRestart = () => void bridge.release.cancelUpdateRestart().then(setUpdateStatus, failed('Couldn’t cancel the restart'))
export const checkForUpdates = () => void bridge.release.checkForUpdates().then(setUpdateStatus, failed('Couldn’t check for updates'))

/** Keeps the store live. Called once, by UpdatePrompt. */
export function followUpdates(): () => void {
  let alive = true
  void bridge.release.updateStatus().then((s) => alive && setUpdateStatus(s))
  const off = bridge.release.onUpdate(setUpdateStatus)
  return () => {
    alive = false
    off()
  }
}

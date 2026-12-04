import { create } from 'zustand'
import { bridge } from '@/bridge'
import type { LocalModelsStatus, LocalRuntimeId } from '@shared/local-models'

interface LocalModelsState {
  /** Undefined until first looked for. */
  status?: LocalModelsStatus
  /** The runtime being started, while Scop waits for it to answer. */
  starting?: LocalRuntimeId
  refresh(): Promise<void>
  start(runtime: LocalRuntimeId): Promise<void>
  pull(name: string): Promise<void>
}

/**
 * What local model runtimes are on this Mac and what they serve (see shared/local-models.ts).
 * Looked up when a model menu or Settings › Agents opens, not kept polling in the background.
 */
export const useLocalModels = create<LocalModelsState>((set, get) => ({
  async refresh() {
    const status = await bridge.agent.localModels().catch(() => undefined)
    if (status) set({ status })
  },
  async start(runtime) {
    set({ starting: runtime })
    const status = await bridge.agent.startLocalRuntime(runtime).catch(() => undefined)
    set({ starting: undefined, ...(status && { status }) })
  },
  async pull(name) {
    // Progress shows through refresh while the download runs.
    const poll = window.setInterval(() => void get().refresh(), 700)
    const started = bridge.agent.pullLocalModel(name).catch(() => undefined)
    void get().refresh()
    const status = await started
    window.clearInterval(poll)
    if (status) set({ status })
  },
}))

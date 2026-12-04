import type { ScopBridge } from '@shared/bridge'
import { LOCAL_RUNTIMES, localModelId, type LocalModel, type LocalModelsStatus, type LocalPull, type LocalRuntimeStatus } from '@shared/local-models'

type Agent = ScopBridge['agent']

/**
 * Local models in the browser build. The preview starts with Ollama installed but stopped and
 * LM Studio missing, so the whole setup can be tried: open Ollama, download a model (simulated
 * progress), pick it in the model menu. The demo starts with two models ready.
 */
export function createWebLocalModels(ready: boolean): Pick<Agent, 'localModels' | 'startLocalRuntime' | 'pullLocalModel'> {
  let ollama: 'running' | 'stopped' = ready ? 'running' : 'stopped'
  let models: LocalModel[] = ready ? [...DEMO_MODELS] : []
  let pull: LocalPull | undefined

  const status = (): LocalModelsStatus => ({
    runtimes: [
      {
        id: 'ollama',
        name: 'Ollama',
        url: LOCAL_RUNTIMES.ollama.defaultUrl,
        state: ollama,
        version: ollama === 'running' ? '0.15.2' : undefined,
        problem: ollama === 'running' ? undefined : 'Ollama is installed but not running.',
        models: ollama === 'running' ? models : [],
      },
      { id: 'lmstudio', name: 'LM Studio', url: LOCAL_RUNTIMES.lmstudio.defaultUrl, state: 'missing', problem: 'LM Studio isn’t installed.', models: [] },
      { id: 'custom', name: LOCAL_RUNTIMES.custom.name, url: '', state: 'unset', models: [] } satisfies LocalRuntimeStatus,
    ],
    pull,
  })

  return {
    localModels: async () => status(),
    async startLocalRuntime(runtime) {
      await wait(1200)
      if (runtime === 'ollama') ollama = 'running'
      return status()
    },
    async pullLocalModel(name) {
      const facts = PULLABLE[name] ?? { sizeBytes: 5_000_000_000, contextLength: 32_768 }
      const total = facts.sizeBytes
      for (let step = 0; step <= 20; step++) {
        pull = { name, status: step < 20 ? `pulling ${name}` : 'success', total, completed: Math.round((total * step) / 20) }
        await wait(220)
      }
      pull = { ...pull!, done: true }
      models = [...models.filter((m) => m.name !== name), { id: localModelId('ollama', name), runtime: 'ollama', name, ...facts }]
      return status()
    },
  }
}

const DEMO_MODELS: LocalModel[] = [
  { id: localModelId('ollama', 'qwen3-coder:30b'), runtime: 'ollama', name: 'qwen3-coder:30b', sizeBytes: 18_600_000_000, contextLength: 262_144, tools: true },
  { id: localModelId('ollama', 'gemma3:4b'), runtime: 'ollama', name: 'gemma3:4b', sizeBytes: 3_300_000_000, contextLength: 131_072, tools: false, vision: true },
]

const wait = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms))

/** What the suggested downloads really are, so a simulated pull lists what Ollama would. Others: tools unknown. */
const PULLABLE: Record<string, { sizeBytes: number; contextLength: number; tools?: boolean }> = {
  'qwen3-coder:30b': { sizeBytes: 18_600_000_000, contextLength: 262_144, tools: true },
  'gpt-oss:20b': { sizeBytes: 13_800_000_000, contextLength: 131_072, tools: true },
  'qwen3:8b': { sizeBytes: 5_200_000_000, contextLength: 40_960, tools: true },
}

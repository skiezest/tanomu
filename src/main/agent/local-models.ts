import { access } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import {
  LOCAL_RUNTIMES,
  atLeast,
  localModelId,
  parseLocalModel,
  runtimeUrl,
  type LocalModel,
  type LocalModelSettings,
  type LocalModelsStatus,
  type LocalPull,
  type LocalRuntimeId,
  type LocalRuntimeStatus,
} from '@shared/local-models'
import { run } from '../exec'

/**
 * Finds the local model runtimes on this Mac and the models they serve, starts one, and downloads
 * models into Ollama. Everything goes over their own HTTP APIs on localhost:
 * - Ollama: /api/version, /api/tags, /api/show (capabilities, context length), /api/pull.
 * - LM Studio: /api/v0/models (type, context length, tool use), else the OpenAI-style /v1/models.
 * - A custom endpoint: /v1/models, which OpenAI- and Anthropic-style servers both answer.
 */

type Fetch = typeof fetch

const PROBE_MS = 1500
const SHOW_MS = 4000

async function getJson<T>(fetchImpl: Fetch, url: string, init?: RequestInit, timeoutMs = PROBE_MS): Promise<T> {
  const response = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(timeoutMs) })
  if (!response.ok) throw new Error(`${url} answered ${response.status}`)
  return (await response.json()) as T
}

/* ───────── Ollama ───────── */

interface OllamaTags {
  models?: { name: string; model?: string; size?: number }[]
}

interface OllamaShow {
  capabilities?: string[]
  model_info?: Record<string, unknown>
}

/** What /api/show says a model can do: its capabilities and the `<arch>.context_length` in its metadata. */
export function readOllamaShow(show: OllamaShow): Pick<LocalModel, 'contextLength' | 'tools' | 'vision'> & { chat: boolean } {
  const capabilities = show.capabilities
  const context = Object.entries(show.model_info ?? {}).find(([key, value]) => key.endsWith('.context_length') && typeof value === 'number')?.[1] as number | undefined
  return {
    contextLength: context,
    tools: capabilities ? capabilities.includes('tools') : undefined,
    vision: capabilities ? capabilities.includes('vision') : undefined,
    // Embedding-only models can't hold a conversation.
    chat: !capabilities || capabilities.includes('completion'),
  }
}

export async function probeOllama(url: string, fetchImpl: Fetch = fetch): Promise<LocalRuntimeStatus> {
  const info = LOCAL_RUNTIMES.ollama
  const base: LocalRuntimeStatus = { id: 'ollama', name: info.name, url, state: 'missing', models: [] }
  let version: string
  try {
    version = (await getJson<{ version: string }>(fetchImpl, `${url}/api/version`)).version
  } catch {
    return (await appInstalled(info.app!)) ? { ...base, state: 'stopped', problem: 'Ollama is installed but not running.' } : { ...base, problem: 'Ollama isn’t installed.' }
  }
  if (info.minVersion && !atLeast(version, info.minVersion)) {
    return { ...base, state: 'outdated', version, problem: `Ollama ${version} is too old to run agents. Update it to ${info.minVersion} or later.` }
  }
  const tags = await getJson<OllamaTags>(fetchImpl, `${url}/api/tags`).catch((): OllamaTags => ({}))
  const models = await Promise.all(
    (tags.models ?? []).map(async (tag): Promise<LocalModel | undefined> => {
      const name = tag.name || tag.model || ''
      const show = await getJson<OllamaShow>(fetchImpl, `${url}/api/show`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: name }) }, SHOW_MS).catch(() => ({}))
      const { chat, ...can } = readOllamaShow(show)
      if (!chat || !name) return undefined
      return { id: localModelId('ollama', name), runtime: 'ollama', name, sizeBytes: tag.size, ...can }
    }),
  )
  return { ...base, state: 'running', version, models: models.filter((m): m is LocalModel => !!m) }
}

/* ───────── LM Studio ───────── */

interface LmStudioModels {
  data?: { id: string; type?: string; max_context_length?: number; loaded_context_length?: number; capabilities?: string[] }[]
}

/** LM Studio's /api/v0/models: language models only, with their context and whether they use tools. */
export function readLmStudioModels(list: LmStudioModels): LocalModel[] {
  return (list.data ?? [])
    .filter((model) => model.id && (!model.type || model.type === 'llm' || model.type === 'vlm'))
    .map((model) => ({
      id: localModelId('lmstudio', model.id),
      runtime: 'lmstudio' as const,
      name: model.id,
      contextLength: model.loaded_context_length ?? model.max_context_length,
      tools: model.capabilities ? model.capabilities.includes('tool_use') : undefined,
      vision: model.type ? model.type === 'vlm' : undefined,
    }))
}

export async function probeLmStudio(url: string, fetchImpl: Fetch = fetch): Promise<LocalRuntimeStatus> {
  const info = LOCAL_RUNTIMES.lmstudio
  const base: LocalRuntimeStatus = { id: 'lmstudio', name: info.name, url, state: 'missing', models: [] }
  try {
    return { ...base, state: 'running', models: readLmStudioModels(await getJson<LmStudioModels>(fetchImpl, `${url}/api/v0/models`)) }
  } catch {
    // Older LM Studio, or a server without the v0 API: the plain model list still works.
  }
  try {
    const list = await getJson<{ data?: { id: string }[] }>(fetchImpl, `${url}/v1/models`)
    return { ...base, state: 'running', models: readLmStudioModels({ data: (list.data ?? []).filter((m) => !/embed/i.test(m.id)) }) }
  } catch {
    if (await appInstalled(info.app!)) return { ...base, state: 'stopped', problem: 'LM Studio is installed, but its server isn’t running.' }
    return { ...base, problem: 'LM Studio isn’t installed.' }
  }
}

/* ───────── Any Anthropic-compatible endpoint ───────── */

export async function probeCustom(url: string, fetchImpl: Fetch = fetch): Promise<LocalRuntimeStatus> {
  const base: LocalRuntimeStatus = { id: 'custom', name: LOCAL_RUNTIMES.custom.name, url, state: 'unset', models: [] }
  if (!url) return base
  try {
    const list = await getJson<{ data?: { id: string }[] }>(fetchImpl, `${url}/v1/models`, { headers: { 'x-api-key': 'scop-local', authorization: 'Bearer scop-local', 'anthropic-version': '2023-06-01' } })
    const models = (list.data ?? []).filter((m) => m.id).map((m): LocalModel => ({ id: localModelId('custom', m.id), runtime: 'custom', name: m.id }))
    return { ...base, state: 'running', models }
  } catch (error) {
    return { ...base, state: 'missing', problem: `Nothing answered at ${url}. ${(error as Error).name === 'TimeoutError' ? 'It timed out.' : ''}`.trim() }
  }
}

/* ───────── Together ───────── */

let pull: LocalPull | undefined

/** Every runtime's state and models, and the download in progress, if any. */
export async function localModels(settings: LocalModelSettings | undefined, fetchImpl: Fetch = fetch): Promise<LocalModelsStatus> {
  const runtimes = await Promise.all([
    probeOllama(runtimeUrl('ollama', settings), fetchImpl),
    probeLmStudio(runtimeUrl('lmstudio', settings), fetchImpl),
    probeCustom(runtimeUrl('custom', settings), fetchImpl),
  ])
  return { runtimes, pull }
}

/** The local model a run asked for, as its runtime serves it now, or why it can't run. */
export async function findLocalModel(id: string, settings: LocalModelSettings | undefined, fetchImpl: Fetch = fetch): Promise<{ model: LocalModel; url: string } | { problem: string }> {
  const parsed = parseLocalModel(id)
  if (!parsed) return { problem: `“${id}” isn’t a local model Tanomu knows how to run.` }
  const url = runtimeUrl(parsed.runtime, settings)
  const status = await probe(parsed.runtime, url, fetchImpl)
  if (status.state !== 'running') return { problem: status.problem ?? `${status.name} isn’t running.` }
  const model = status.models.find((m) => m.name === parsed.name)
  // A custom endpoint may serve models it doesn't list; let it answer for itself.
  if (!model && parsed.runtime !== 'custom') return { problem: `${status.name} doesn’t have ${parsed.name} any more. Pick another model, or download it again in Settings › Agents.` }
  return { model: model ?? { id, runtime: parsed.runtime, name: parsed.name }, url }
}

function probe(runtime: LocalRuntimeId, url: string, fetchImpl: Fetch): Promise<LocalRuntimeStatus> {
  if (runtime === 'ollama') return probeOllama(url, fetchImpl)
  if (runtime === 'lmstudio') return probeLmStudio(url, fetchImpl)
  return probeCustom(url, fetchImpl)
}

/** Opens Ollama or LM Studio (and starts LM Studio's server), then waits up to ~15 s for it to answer. */
export async function startLocalRuntime(runtime: LocalRuntimeId, settings: LocalModelSettings | undefined): Promise<LocalModelsStatus> {
  const app = LOCAL_RUNTIMES[runtime].app
  if (!app) return localModels(settings)
  await run('open', ['-g', '-a', app]).catch(() => undefined)
  if (runtime === 'lmstudio') {
    // Opening LM Studio doesn't start its server; its own CLI does.
    const lms = join(homedir(), '.lmstudio', 'bin', 'lms')
    if (await exists(lms)) await run(lms, ['server', 'start'], { timeoutMs: 20_000 }).catch(() => undefined)
  }
  const url = runtimeUrl(runtime, settings)
  for (let waited = 0; waited < 15_000; waited += 500) {
    const { state } = await probe(runtime, url, fetch)
    if (state === 'running' || state === 'outdated') break
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  return localModels(settings)
}

/**
 * Downloads a model into Ollama (POST /api/pull), keeping its progress for `localModels` to report.
 * One download at a time; resolves when it finishes or fails.
 */
export async function pullOllamaModel(name: string, settings: LocalModelSettings | undefined, fetchImpl: Fetch = fetch): Promise<LocalModelsStatus> {
  if (pull && !pull.done && !pull.error) return localModels(settings, fetchImpl)
  const model = name.trim()
  pull = { name: model, status: 'Starting' }
  try {
    const response = await fetchImpl(`${runtimeUrl('ollama', settings)}/api/pull`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model, stream: true }) })
    if (!response.ok || !response.body) throw new Error(response.status === 404 ? `Ollama has no model called ${model}.` : `Ollama answered ${response.status}.`)
    await readLines(response.body, (line) => {
      const event = JSON.parse(line) as { status?: string; total?: number; completed?: number; error?: string }
      if (event.error) throw new Error(event.error)
      pull = { name: model, status: event.status ?? pull?.status ?? '', total: event.total ?? pull?.total, completed: event.completed ?? (event.total ? 0 : pull?.completed) }
    })
    pull = { ...pull, done: true }
  } catch (error) {
    pull = { name: model, status: 'Failed', error: (error as Error).message }
  }
  return localModels(settings, fetchImpl)
}

async function readLines(body: ReadableStream<Uint8Array>, onLine: (line: string) => void): Promise<void> {
  const decoder = new TextDecoder()
  let buffered = ''
  for await (const chunk of body as unknown as AsyncIterable<Uint8Array>) {
    buffered += decoder.decode(chunk, { stream: true })
    const lines = buffered.split('\n')
    buffered = lines.pop() ?? ''
    for (const line of lines) if (line.trim()) onLine(line)
  }
  if (buffered.trim()) onLine(buffered)
}

const exists = (path: string) => access(path).then(() => true, () => false)

/** Whether a Mac app is in /Applications or ~/Applications. */
async function appInstalled(app: string): Promise<boolean> {
  return (await exists(`/Applications/${app}.app`)) || exists(join(homedir(), 'Applications', `${app}.app`))
}

/** Forgets a finished or failed download, so its row goes away (tests, and after it's shown). */
export function clearPull() {
  if (!pull || pull.done || pull.error) pull = undefined
}

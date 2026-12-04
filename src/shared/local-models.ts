/**
 * Local models: models served on this Mac by Ollama, LM Studio or any Anthropic-compatible endpoint.
 *
 * A local model runs through the same Claude Code CLI as every other task, pointed at the runtime's
 * Anthropic-compatible API (ANTHROPIC_BASE_URL), so a local task streams, uses tools, stops and
 * resumes like any other. Its id in a task or in Settings is `local:<runtime>/<model>`, so it can't
 * be mistaken for a Claude model, and the runtime it needs travels with it.
 */

export type LocalRuntimeId = 'ollama' | 'lmstudio' | 'custom'

export interface LocalRuntimeInfo {
  id: LocalRuntimeId
  name: string
  /** Where it listens unless Settings say otherwise. */
  defaultUrl: string
  /** Its Mac app, which Scop opens to start it. */
  app?: string
  /** Where to get it. */
  downloadUrl?: string
  /** The first version with an Anthropic-compatible API, which Claude Code needs. */
  minVersion?: string
}

export const LOCAL_RUNTIMES: Record<LocalRuntimeId, LocalRuntimeInfo> = {
  ollama: { id: 'ollama', name: 'Ollama', defaultUrl: 'http://localhost:11434', app: 'Ollama', downloadUrl: 'https://ollama.com/download', minVersion: '0.14.0' },
  lmstudio: { id: 'lmstudio', name: 'LM Studio', defaultUrl: 'http://localhost:1234', app: 'LM Studio', downloadUrl: 'https://lmstudio.ai/download', minVersion: '0.4.1' },
  custom: { id: 'custom', name: 'Custom endpoint', defaultUrl: '' },
}

/** Settings › Agents › Local models: where each runtime listens, when it isn't the default. */
export interface LocalModelSettings {
  ollamaUrl?: string
  lmstudioUrl?: string
  /** Any server that speaks Anthropic's Messages API (llama.cpp's server, vLLM, LiteLLM…). */
  customUrl?: string
}

/** The base URL Scop talks to for a runtime, without a trailing slash; empty for a custom endpoint that isn't set. */
export function runtimeUrl(runtime: LocalRuntimeId, settings: LocalModelSettings | undefined): string {
  const own = runtime === 'ollama' ? settings?.ollamaUrl : runtime === 'lmstudio' ? settings?.lmstudioUrl : settings?.customUrl
  return (own?.trim() || LOCAL_RUNTIMES[runtime].defaultUrl).replace(/\/+$/, '').replace(/\/v1$/, '')
}

const PREFIX = 'local:'

export const isLocalModel = (model: string | undefined): boolean => !!model?.trim().startsWith(PREFIX)

/** local:ollama/qwen3-coder:30b for qwen3-coder:30b served by Ollama. */
export const localModelId = (runtime: LocalRuntimeId, name: string): string => `${PREFIX}${runtime}/${name}`

/** The runtime and the name it knows the model by, or undefined for any other id. */
export function parseLocalModel(model: string | undefined): { runtime: LocalRuntimeId; name: string } | undefined {
  if (!model || !isLocalModel(model)) return undefined
  const rest = model.trim().slice(PREFIX.length)
  const slash = rest.indexOf('/')
  const runtime = rest.slice(0, slash) as LocalRuntimeId
  const name = rest.slice(slash + 1)
  return slash > 0 && name && runtime in LOCAL_RUNTIMES ? { runtime, name } : undefined
}

/** The model's own name, without Ollama's ":latest" tag or a publisher folder: "qwen3-coder:30b", "gemma-3-27b". */
export function localLabel(model: string): string {
  const parsed = parseLocalModel(model)
  if (!parsed) return model
  return parsed.name.replace(/:latest$/, '').split('/').pop() || parsed.name
}

/** One model a running runtime serves. */
export interface LocalModel {
  /** local:<runtime>/<name> */
  id: string
  runtime: LocalRuntimeId
  name: string
  sizeBytes?: number
  /** The most tokens it can take, when the runtime says. */
  contextLength?: number
  /** Whether it can call tools; undefined when the runtime doesn't say. */
  tools?: boolean
  vision?: boolean
}

export type LocalRuntimeState =
  /** Answering, with an Anthropic-compatible API. */
  | 'running'
  /** Answering, but too old for Claude Code (no Anthropic-compatible API). */
  | 'outdated'
  /** Installed, not running. */
  | 'stopped'
  /** Not on this Mac (or, for a custom endpoint, not answering). */
  | 'missing'
  /** A custom endpoint with no URL set. */
  | 'unset'

export interface LocalRuntimeStatus {
  id: LocalRuntimeId
  name: string
  url: string
  state: LocalRuntimeState
  version?: string
  /** What's wrong, in a sentence, when it isn't running. */
  problem?: string
  models: LocalModel[]
}

/** A model Scop is downloading into Ollama. */
export interface LocalPull {
  name: string
  /** Ollama's own words for the step ("pulling manifest", "verifying sha256 digest"…). */
  status: string
  completed?: number
  total?: number
  done?: boolean
  error?: string
}

export interface LocalModelsStatus {
  runtimes: LocalRuntimeStatus[]
  pull?: LocalPull
}

/** Every model the running runtimes serve, in the order they're listed. */
export const runningModels = (status: LocalModelsStatus | undefined): LocalModel[] =>
  (status?.runtimes ?? []).filter((runtime) => runtime.state === 'running').flatMap((runtime) => runtime.models)

/* ───────── What a local model can do ───────── */

/** Claude Code's own instructions and tool definitions take about this much before the task starts. */
export const AGENT_BASE_TOKENS = 24_000
/** Below this a task can't do real work: the base plus a few files. */
export const MIN_AGENT_CONTEXT = 32_000
/** Ollama and LM Studio both suggest at least this much for coding agents. */
export const GOOD_AGENT_CONTEXT = 64_000

/** "128K" for 131072. */
export function tokensLabel(tokens: number): string {
  if (tokens >= 1_000_000) return `${+(tokens / 1_048_576).toFixed(1)}M`
  return `${Math.round(tokens / 1024)}K`
}

/** "19 GB" for a model's size on disk. */
export function sizeLabel(bytes: number): string {
  if (bytes >= 1e9) return `${+(bytes / 1e9).toFixed(bytes >= 1e10 ? 0 : 1)} GB`
  return `${Math.round(bytes / 1e6)} MB`
}

export type LimitTone = 'danger' | 'warning'

export interface LocalLimit {
  tone: LimitTone
  /** A few words for the menu. */
  short: string
  /** What it means for a task, for the thread. */
  text: string
}

/**
 * What a local model can't do that a task needs, plainly: a model without tool calling can only
 * answer in text (no files, commands or updates on the card), and one with a small context
 * fills up before the work starts. Unknowns are said too, rather than promised.
 */
export function localLimits(model: LocalModel | undefined): LocalLimit[] {
  if (!model) return []
  const limits: LocalLimit[] = []
  const name = localLabel(model.id)
  if (model.tools === false) {
    limits.push({ tone: 'danger', short: 'No tools', text: `${name} can't call tools, so it can only answer in text: it can't read or edit files, run commands or update the card.` })
  }
  if (model.contextLength && model.contextLength < MIN_AGENT_CONTEXT) {
    limits.push({ tone: 'danger', short: `${tokensLabel(model.contextLength)} context`, text: `${name} takes ${tokensLabel(model.contextLength)} tokens, and Claude Code's own instructions use about ${tokensLabel(AGENT_BASE_TOKENS)} of that, so there's almost no room for the task.` })
  } else if (model.contextLength && model.contextLength < GOOD_AGENT_CONTEXT) {
    limits.push({ tone: 'warning', short: `${tokensLabel(model.contextLength)} context`, text: `${name} takes ${tokensLabel(model.contextLength)} tokens, so long tasks will compact often and may lose track. Keep tasks small.` })
  }
  return limits
}

/** What the thread says when a local run starts: the model's limits, and what its runtime may limit on top. */
export function localRunNotes(model: LocalModel): LocalLimit[] {
  const notes = localLimits(model)
  if (model.runtime === 'ollama' && !notes.some((note) => note.tone === 'danger')) {
    notes.push({ tone: 'warning', short: 'Ollama context', text: `Ollama runs models at the context length set in its own settings, which can be shorter than the model allows. Set it to ${tokensLabel(GOOD_AGENT_CONTEXT)} or more for agents.` })
  }
  return notes
}

/** The menu's second line: where it runs, what it can do, and what it can't. "Ollama · 256K context · tools" */
export function localDescription(model: LocalModel): string {
  const parts = [LOCAL_RUNTIMES[model.runtime].name]
  if (model.contextLength) parts.push(`${tokensLabel(model.contextLength)} context${model.contextLength < MIN_AGENT_CONTEXT ? ', too small' : ''}`)
  if (model.tools === true) parts.push('tools')
  if (model.tools === false) parts.push('no tools: text only')
  return parts.join(' · ')
}

/** How long a local model's replies may be: Claude Code's 32K default would not leave a small model room for the conversation. */
export function localMaxOutput(contextLength: number | undefined): number | undefined {
  return contextLength ? Math.max(4096, Math.min(32_000, Math.floor(contextLength / 4))) : undefined
}

/**
 * Claude Code's environment for a run on a local model: the runtime's endpoint instead of
 * Anthropic's, every model alias (the ones subagents and background jobs ask for) mapped to the
 * local model, so nothing quietly calls Claude, and nothing that phones home.
 */
export function localRunEnv(url: string, model: LocalModel | { name: string; contextLength?: number }): Record<string, string> {
  const { name, contextLength } = model
  const maxOutput = localMaxOutput(contextLength)
  return {
    ANTHROPIC_BASE_URL: url,
    // Local servers ignore the key, but Claude Code needs one to skip its own sign-in.
    ANTHROPIC_AUTH_TOKEN: 'scop-local',
    ANTHROPIC_API_KEY: '',
    ANTHROPIC_MODEL: name,
    ANTHROPIC_DEFAULT_OPUS_MODEL: name,
    ANTHROPIC_DEFAULT_SONNET_MODEL: name,
    ANTHROPIC_DEFAULT_HAIKU_MODEL: name,
    ANTHROPIC_SMALL_FAST_MODEL: name,
    CLAUDE_CODE_SUBAGENT_MODEL: name,
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    // Claude Code assumes 200K for a model it doesn't know and would overflow a smaller one before compacting.
    ...(contextLength ? { CLAUDE_CODE_MAX_CONTEXT_TOKENS: String(contextLength) } : {}),
    ...(maxOutput ? { CLAUDE_CODE_MAX_OUTPUT_TOKENS: String(maxOutput) } : {}),
  }
}

/** Variables from the user's shell that would send a local run to Anthropic, Bedrock or Vertex instead. */
export const CLOUD_ENV = ['CLAUDE_CODE_OAUTH_TOKEN', 'CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_USE_VERTEX', 'CLAUDE_CODE_USE_FOUNDRY', 'CLAUDE_CODE_EFFORT_LEVEL', 'ANTHROPIC_CUSTOM_HEADERS']

/** The environment as a local run gets it: the cloud settings out, the local ones in. */
export function withLocalEnv(env: NodeJS.ProcessEnv, local: Record<string, string>): NodeJS.ProcessEnv {
  const next = { ...env }
  for (const key of CLOUD_ENV) delete next[key]
  return { ...next, ...local }
}

/* ───────── Getting one ───────── */

export interface SuggestedModel {
  name: string
  size: string
  description: string
}

/** Models Scop offers to download into Ollama when there are none: each calls tools and takes a long context. */
export const SUGGESTED_OLLAMA_MODELS: SuggestedModel[] = [
  { name: 'qwen3-coder:30b', size: '19 GB', description: 'Strong at code, calls tools, 256K context. Needs 32 GB of memory.' },
  { name: 'gpt-oss:20b', size: '14 GB', description: 'Good all-rounder that calls tools. Needs 16 GB of memory.' },
  { name: 'qwen3:8b', size: '5 GB', description: 'Small and quick, for light jobs. Runs on most Macs.' },
]

/** Whether `version` is at least `min` (numeric dotted versions; anything after a dash is ignored). */
export function atLeast(version: string, min: string): boolean {
  const a = version.split('-')[0].split('.').map((part) => Number.parseInt(part, 10) || 0)
  const b = min.split('.').map(Number)
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const [x, y] = [a[i] ?? 0, b[i] ?? 0]
    if (x !== y) return x > y
  }
  return true
}

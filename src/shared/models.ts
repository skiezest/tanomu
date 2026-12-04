import type { AgentProvider } from './types'
import { isLocalModel, localDescription, localLabel, type LocalModel } from './local-models'

/**
 * Which model runs a task or the Delegate, always named by its version, never
 * as a vague "default". A task can pick its own; without one it uses Settings ›
 * Agents › Model, and without that DEFAULT_CLAUDE_MODEL. Scop passes the exact
 * model id to Claude Code, so the name you see is the model that runs.
 */

export interface ModelChoice {
  value: string
  label: string
  /** What it is for, short enough to share the model menu's one line with the name. */
  description?: string
  /** The heading of the group it starts ("Local"). */
  section?: string
}

/** The models the picker offers first, with number keys 1–3. */
export const CLAUDE_MODELS: ModelChoice[] = [
  { value: 'claude-opus-5-5', label: 'Opus 5.5', description: 'Most capable, for hard work' },
  { value: 'claude-sonnet-5-5', label: 'Sonnet 5.5', description: 'Fast, for everyday work' },
  { value: 'claude-haiku-5-5', label: 'Haiku 5.5', description: 'Quickest, for small jobs' },
]

/** Behind "More models". */
export const MORE_CLAUDE_MODELS: ModelChoice[] = [
  { value: 'claude-fable-5-2', label: 'Fable 5.2' },
  { value: 'claude-opus-5', label: 'Opus 5' },
  { value: 'claude-opus-4-8', label: 'Opus 4.8' },
]

export const DEFAULT_CLAUDE_MODEL = 'claude-opus-5-5'

/** The menu row that shows MORE_CLAUDE_MODELS. */
export const MORE_MODELS = 'more-models'

/** The menu row shown when no local runtime is running: it opens Settings › Agents › Local models. */
export const SET_UP_LOCAL = 'set-up-local'

export const ALL_CLAUDE_MODELS = [...CLAUDE_MODELS, ...MORE_CLAUDE_MODELS]

/** Claude Code's family aliases, which older settings and tasks stored, as the version they run today. */
const ALIASES: Record<string, string> = { opus: 'claude-opus-5-5', sonnet: 'claude-sonnet-5-5', haiku: 'claude-haiku-5-5' }

/** A stored model as a model id: an alias becomes its current version. */
export const normalizeModel = (model: string): string => ALIASES[model.trim().toLowerCase()] ?? model.trim()

/** Models Claude Code runs: Claude's, and local ones it reaches through their runtime's Anthropic-compatible API. */
const isClaudeModel = (model: string) => model.trim().toLowerCase() in ALIASES || model.trim().startsWith('claude-') || isLocalModel(model)

/** The model a run uses: its own pick, else the setting, else (for Claude) DEFAULT_CLAUDE_MODEL. Undefined leaves Codex on its own default. */
export function resolveModel(provider: AgentProvider, own: string | undefined, setting: string | undefined): string | undefined {
  const model = ownModelFor(own, provider) ?? ownModelFor(setting, provider)
  if (model) return normalizeModel(model)
  return provider === 'claude' ? DEFAULT_CLAUDE_MODEL : undefined
}

/** "Opus 5.5" for claude-opus-5-5 and the opus alias; "Sonnet 4.5" for an unlisted claude-sonnet-4-5-20250929; anything else as given. */
export function labelOf(model: string): string {
  const id = normalizeModel(model)
  if (isLocalModel(id)) return localLabel(id)
  const known = ALL_CLAUDE_MODELS.find((m) => m.value === id)
  if (known) return known.label
  const match = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?$/.exec(id)
  if (!match) return id
  const [, family, major, minor] = match
  return `${family[0].toUpperCase()}${family.slice(1)} ${minor ? `${major}.${minor}` : major}`
}

/**
 * The picker's rows: the main models with keys 1–3, then "More models" (or,
 * once opened, the rest with keys from 4), then the local models the running
 * runtimes serve, or a row to set one up. The model in use is always listed,
 * even an id Scop doesn't know or a local model whose runtime has stopped.
 * `local` undefined means not looked for yet: no local rows.
 */
export function modelChoices(provider: AgentProvider, current: string | undefined, expanded = false, local?: LocalModel[]): (ModelChoice & { key?: string })[] {
  const id = current ? normalizeModel(current) : undefined
  if (provider !== 'claude') return id ? [{ value: id, label: labelOf(id), key: '1' }] : []
  const open = expanded || (!!id && MORE_CLAUDE_MODELS.some((m) => m.value === id))
  const rows: ModelChoice[] = [...CLAUDE_MODELS, ...(open ? MORE_CLAUDE_MODELS : [])]
  if (id && !isLocalModel(id) && !rows.some((r) => r.value === id)) rows.push({ value: id, label: labelOf(id), description: id })
  const keyed = rows.map((row, index) => ({ ...row, key: index < 9 ? String(index + 1) : undefined }))
  const claude = open ? keyed : [...keyed, { value: MORE_MODELS, label: 'More models' }]
  return local ? [...claude, ...localChoices(id, local)] : claude
}

/** The menu's Local group: each model with where it runs and what it can't do. */
function localChoices(current: string | undefined, local: LocalModel[]): ModelChoice[] {
  const rows: ModelChoice[] = local.map((model) => ({ value: model.id, label: labelOf(model.id), description: localDescription(model) }))
  if (current && isLocalModel(current) && !rows.some((row) => row.value === current)) rows.push({ value: current, label: labelOf(current), description: 'Not running' })
  if (!rows.length) rows.push({ value: SET_UP_LOCAL, label: 'Set up a local model…', description: 'Ollama or LM Studio' })
  return rows.map((row, index) => (index === 0 ? { ...row, section: 'Local' } : row))
}

/** A task's own model for the provider that runs it: a Claude model means nothing to Codex, and the other way round. */
export function ownModelFor(model: string | undefined, provider: AgentProvider): string | undefined {
  if (!model?.trim()) return undefined
  return (provider === 'claude') === isClaudeModel(model) ? model : undefined
}

/* ───────── Subagents on any model ───────── */

const SUBAGENT_PREFIX = 'scop-'

/** The Claude Code subagent that runs on a model: claude-fable-5-2 → scop-fable-5-2. */
export const subagentFor = (model: string): string => `${SUBAGENT_PREFIX}${normalizeModel(model).replace(/^claude-/, '')}`

/** The model one of Scop's model subagents runs on, or undefined for any other subagent. */
export function modelOfSubagent(name: string): string | undefined {
  return ALL_CLAUDE_MODELS.find((m) => subagentFor(m.value) === name)?.value
}

export interface SubagentDefinition {
  description: string
  prompt: string
  model: string
  /** Tools the subagent may not use; without, it has the task agent's tools. */
  disallowedTools?: string[]
  /** Run without the repository's CLAUDE.md, as Claude Code's own search agent does. */
  omitClaudeMd?: boolean
}

/**
 * Claude Code's `--agents`: one general-purpose subagent per model, so a task
 * can hand a piece of work to any model the user names ("use Haiku for the
 * search", "get a Fable 5.2 second opinion"), whatever the task itself runs on.
 * Tools are left out, so each one has the same tools as the task's agent.
 */
export function modelSubagents(): Record<string, SubagentDefinition> {
  return Object.fromEntries(
    ALL_CLAUDE_MODELS.map((m) => [
      subagentFor(m.value),
      {
        description: `General-purpose agent that runs on ${m.label} (${m.value}). Use it when the user asks for a subagent, a second opinion or a part of the work on ${m.label}.`,
        prompt: 'You are a subagent working on part of a task for another agent. Do the work you are given thoroughly, using whatever tools it needs, then report back what you found or did, concisely and with file paths where they help.',
        model: m.value,
      },
    ]),
  )
}

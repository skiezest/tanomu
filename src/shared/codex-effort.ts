import { isAnyEffort, nearestEffort, type AnyEffort, type EffortOption } from './effort'

/**
 * Codex's reasoning effort (`model_reasoning_effort`). Its levels differ from Claude Code's and
 * from model to model: one has Low to Max, another adds Ultra, older ones have Minimal. Codex
 * keeps the list for each model in its own catalog (~/.codex/models_cache.json), which Scop reads,
 * so the model menu shows exactly what the chosen model takes.
 *
 * Without a pick (the task's own, else Settings' Codex effort) Scop passes nothing, so Codex runs
 * as it always has: at the level in ~/.codex/config.toml, else the model's own default.
 */

export interface CodexLevel {
  effort: AnyEffort
  /** Codex's own words for it, from its catalog. */
  description?: string
}

export interface CodexModel {
  slug: string
  label: string
  levels: CodexLevel[]
  /** What the model runs at when nothing sets a level. */
  defaultLevel?: AnyEffort
}

/** What Codex itself would use, read from its files. Empty when Codex has never run. */
export interface CodexCatalog {
  models: CodexModel[]
  /** `model` in config.toml: what runs when Scop names no model. */
  model?: string
  /** `model_reasoning_effort` in config.toml: what runs when Scop passes no level. */
  effort?: AnyEffort
}

export const EMPTY_CODEX_CATALOG: CodexCatalog = { models: [] }

/** For a model Codex's catalog doesn't list: the levels every current Codex model has. */
export const CODEX_FALLBACK_LEVELS: AnyEffort[] = ['low', 'medium', 'high', 'xhigh']

/** What Codex models run at without a level, when the catalog doesn't say. */
const CODEX_DEFAULT_LEVEL: AnyEffort = 'medium'

/** Codex's names for its levels, as its /model menu shows them. */
const NAMES: Record<AnyEffort, { label: string; description: string }> = {
  none: { label: 'None', description: 'Answers without reasoning first.' },
  minimal: { label: 'Minimal', description: 'The lightest reasoning, for the quickest replies.' },
  low: { label: 'Low', description: 'Fast responses with lighter reasoning.' },
  medium: { label: 'Medium', description: 'Balances speed and reasoning depth for everyday tasks.' },
  high: { label: 'High', description: 'Greater reasoning depth for complex problems.' },
  xhigh: { label: 'Extra high', description: 'Extra high reasoning depth for complex problems.' },
  max: { label: 'Max', description: 'Maximum reasoning depth for the hardest problems.' },
  ultra: { label: 'Ultra', description: 'Maximum reasoning with automatic task delegation.' },
}

export const codexEffortLabel = (effort: AnyEffort): string => NAMES[effort]?.label ?? effort

/** The catalog's entry for a model (the one config.toml names when Scop names none). */
export function codexModelOf(catalog: CodexCatalog, model: string | undefined): CodexModel | undefined {
  const slug = (model ?? catalog.model)?.trim()
  return slug ? catalog.models.find((m) => m.slug === slug) : undefined
}

/** The levels a Codex model takes, lowest first, with Codex's descriptions. */
export function codexEffortOptions(catalog: CodexCatalog, model: string | undefined): EffortOption[] {
  const known = codexModelOf(catalog, model)?.levels
  const levels: CodexLevel[] = known?.length ? known : CODEX_FALLBACK_LEVELS.map((effort) => ({ effort }))
  return levels.map(({ effort, description }) => ({ value: effort, ...NAMES[effort], description: sentence(description) ?? NAMES[effort].description }))
}

/**
 * The level Scop passes to Codex: the first real pick (the task's own, then Settings'), as the
 * nearest one the model takes. Undefined without a pick, so Codex keeps its own level.
 */
export function codexRunEffort(catalog: CodexCatalog, model: string | undefined, ...picks: (string | undefined)[]): AnyEffort | undefined {
  const wanted = picks.find(isAnyEffort)
  if (!wanted) return undefined
  return nearestEffort(codexEffortOptions(catalog, model).map((o) => o.value), wanted)
}

/** The level a Codex run gets: what Scop passes, else config.toml's, else the model's default. */
export function codexShownEffort(catalog: CodexCatalog, model: string | undefined, ...picks: (string | undefined)[]): AnyEffort {
  const levels = codexEffortOptions(catalog, model).map((o) => o.value)
  const own = codexRunEffort(catalog, model, ...picks) ?? catalog.effort ?? codexModelOf(catalog, model)?.defaultLevel ?? CODEX_DEFAULT_LEVEL
  return nearestEffort(levels, own) ?? own
}

/** Codex takes the level as a config override, so nothing is written to the user's config.toml. */
export function codexEffortArgs(effort: AnyEffort | undefined): string[] {
  return effort ? ['-c', `model_reasoning_effort=${JSON.stringify(effort)}`] : []
}

/* ───────── Reading Codex's files ───────── */

/** Codex's models_cache.json and config.toml as a catalog. Anything unreadable is left out. */
export function parseCodexCatalog(modelsCache: string | undefined, configToml: string | undefined): CodexCatalog {
  const config = topLevelToml(configToml ?? '')
  const effort = config.model_reasoning_effort
  return {
    models: parseModels(modelsCache),
    ...(config.model ? { model: config.model } : {}),
    ...(isAnyEffort(effort) ? { effort } : {}),
  }
}

function parseModels(json: string | undefined): CodexModel[] {
  let data: unknown
  try {
    data = json ? JSON.parse(json) : undefined
  } catch {
    return []
  }
  const models = (data as { models?: unknown })?.models
  if (!Array.isArray(models)) return []
  return models.flatMap((raw): CodexModel[] => {
    const m = raw as Record<string, unknown>
    if (typeof m.slug !== 'string') return []
    const levels = (Array.isArray(m.supported_reasoning_levels) ? m.supported_reasoning_levels : []).flatMap((level): CodexLevel[] => {
      const { effort, description } = (level ?? {}) as Record<string, unknown>
      // A level a newer Codex added that Scop doesn't know yet is left out rather than guessed at.
      if (!isAnyEffort(effort)) return []
      return [{ effort, ...(typeof description === 'string' ? { description } : {}) }]
    })
    const defaultLevel = isAnyEffort(m.default_reasoning_level) ? m.default_reasoning_level : undefined
    return [{ slug: m.slug, label: typeof m.display_name === 'string' ? m.display_name : m.slug, levels, ...(defaultLevel ? { defaultLevel } : {}) }]
  })
}

/** The string keys of a TOML file before its first [table], which is all Scop needs from config.toml. */
function topLevelToml(text: string): Record<string, string> {
  const values: Record<string, string> = {}
  for (const line of text.split('\n')) {
    const trimmed = line.trim()
    if (trimmed.startsWith('[')) break
    const match = /^([A-Za-z0-9_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/.exec(trimmed)
    if (match) values[match[1]] = match[2] ?? match[3]
  }
  return values
}

const sentence = (text: string | undefined) => (text?.trim() ? (/[.!?]$/.test(text.trim()) ? text.trim() : `${text.trim()}.`) : undefined)

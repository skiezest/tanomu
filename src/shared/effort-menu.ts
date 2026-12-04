import { codexEffortOptions, codexShownEffort, type CodexCatalog } from './codex-effort'
import { EFFORTS, effortsFor, isAnyEffort, runEffort, type AnyEffort, type EffortOption } from './effort'
import type { AgentProvider } from './types'

/** A model's effort levels as the model menu shows them, with the CLI's own names. */
export interface EffortMenu {
  options: EffortOption[]
  /** What the next turn runs at. */
  level: AnyEffort
  /** What it runs at without a pick of its own (Settings', else the CLI's default). */
  defaultLevel: AnyEffort
}

/**
 * The effort row for `model` on `provider`: Claude Code's levels for a Claude model, Codex's for
 * a Codex one (from its catalog). Undefined for a model that takes no effort, or a Claude
 * run with no model.
 */
export function effortMenu(provider: AgentProvider, model: string | undefined, catalog: CodexCatalog, own: AnyEffort | undefined, fallback: AnyEffort | undefined): EffortMenu | undefined {
  if (provider === 'codex') {
    return { options: codexEffortOptions(catalog, model), level: codexShownEffort(catalog, model, own, fallback), defaultLevel: codexShownEffort(catalog, model, fallback) }
  }
  if (!model) return undefined
  const level = runEffort(model, own, fallback)
  const defaultLevel = runEffort(model, fallback)
  if (!level || !defaultLevel) return undefined
  const levels = effortsFor(model)
  return { options: EFFORTS.filter((choice) => levels.includes(choice.value)), level, defaultLevel }
}

/** The label of a level in a menu's options, e.g. "Extra high". */
export const optionLabel = (menu: EffortMenu, level: AnyEffort = menu.level): string => menu.options.find((o) => o.value === level)?.label ?? level

/** Effort rows share the model menu with model rows, so their values carry a prefix no model id has. */
const EFFORT_ROW = 'effort:'

/** One of the model menu's rows, in the shape of the design system's MenuItem. */
export interface EffortRow {
  value: string
  label: string
  description: string
  /** "Default" on the level that runs without a pick. */
  hint?: string
  /** "Effort" on the first row, which starts the group. */
  section?: string
}

/** The menu's levels as rows under the models: an Effort group, the default level marked. */
export const effortRows = (menu: EffortMenu): EffortRow[] =>
  menu.options.map((option, index) => ({
    value: effortRowValue(option.value),
    label: option.label,
    description: option.description,
    hint: option.value === menu.defaultLevel ? 'Default' : undefined,
    section: index === 0 ? 'Effort' : undefined,
  }))

export const effortRowValue = (level: AnyEffort): string => `${EFFORT_ROW}${level}`

/** The level an effort row stands for; undefined for any other row (a model). */
export function effortOfRow(value: string): AnyEffort | undefined {
  if (!value.startsWith(EFFORT_ROW)) return undefined
  const level = value.slice(EFFORT_ROW.length)
  return isAnyEffort(level) ? level : undefined
}

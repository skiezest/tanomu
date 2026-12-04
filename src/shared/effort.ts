import { normalizeModel } from './models'
import { isLocalModel } from './local-models'

/**
 * How hard a Claude model thinks before it acts (Claude Code's `--effort`). Higher effort means
 * more thinking per step, which the agent re-reads on every later call, so it is the setting
 * that moves usage the most: Claude Code's own catalog rates Opus 5.5 at Extra high as about
 * 1.7× the cost of High, and Max as about 3.4×.
 *
 * A task (or the Delegate) can pick its own; without one it uses Settings › Agents › Effort;
 * without that, High. Scop always passes the level, so Claude Code's own setting (and a level
 * in the user's shell) never decides how hard Scop's agents think.
 */
export const EFFORT_LEVELS = ['low', 'medium', 'high', 'xhigh', 'max'] as const
export type Effort = (typeof EFFORT_LEVELS)[number]

export interface EffortChoice {
  value: Effort
  label: string
  /** What it is for, then what it costs against High (on Opus 5.5): one short line in the model menu. */
  description: string
}

/** What runs when nobody picks a level: Claude Code's catalog prices it at 0.6× Extra high. */
export const DEFAULT_EFFORT: Effort = 'high'

// Claude Code's effort_cost_index for Opus 5.5 (2.1.327): low 0.48, medium 0.66, high 1, xhigh 1.66, max 3.44.
export const EFFORTS: EffortChoice[] = [
  { value: 'low', label: 'Low', description: 'Small jobs, half the usage' },
  { value: 'medium', label: 'Medium', description: 'Everyday work, ⅔ the usage' },
  { value: 'high', label: 'High', description: 'Tricky changes, thinks first' },
  { value: 'xhigh', label: 'Extra high', description: 'Hard problems, 1.7× the usage' },
  { value: 'max', label: 'Max', description: 'Thinks longest, 3.4× the usage' },
]

const LEVELS: Effort[] = [...EFFORT_LEVELS]

export const isEffort = (value: unknown): value is Effort => LEVELS.includes(value as Effort)

/**
 * Every level either CLI knows, lowest first. Claude Code has Low to Max; Codex names its own
 * per model (see codex-effort.ts), from None and Minimal up to Ultra. A task keeps one level,
 * so a pick made for one CLI runs at the nearest level the other has.
 */
export const EFFORT_SCALE = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'] as const
export type AnyEffort = (typeof EFFORT_SCALE)[number]

const SCALE: AnyEffort[] = [...EFFORT_SCALE]

export const isAnyEffort = (value: unknown): value is AnyEffort => SCALE.includes(value as AnyEffort)

/** `wanted`, or the nearest of `levels` below it, else the lowest. Undefined when there are no levels. */
export function nearestEffort<T extends AnyEffort>(levels: T[], wanted: AnyEffort): T | undefined {
  const rank = SCALE.indexOf(wanted)
  return [...levels].reverse().find((level) => SCALE.indexOf(level) <= rank) ?? levels[0]
}

/** One level as a menu shows it. */
export interface EffortOption {
  value: AnyEffort
  label: string
  description: string
}

export const effortLabel = (effort: Effort): string => EFFORTS.find((choice) => choice.value === effort)?.label ?? effort

/**
 * Models whose levels aren't the usual five, from Claude Code's model catalog (2.1.327). Every
 * model Scop lists has all five; these are ids someone may still have in Settings or a task.
 */
const MODEL_LEVELS: Record<string, Effort[]> = {
  'claude-opus-4-6': ['low', 'medium', 'high', 'max'],
  'claude-sonnet-4-6': ['low', 'medium', 'high', 'max'],
  'claude-haiku-4-5': [],
}

/** The levels a model offers, lowest first. Empty for a model that doesn't take an effort. */
export function effortsFor(model: string): Effort[] {
  // Scop sets no effort for a local model: its runtime decides how it thinks.
  if (isLocalModel(model)) return []
  const id = normalizeModel(model).replace(/-\d{8}$/, '')
  return MODEL_LEVELS[id] ?? LEVELS
}

/**
 * The effort a run on `model` gets: the first real pick (the task's or the Delegate's own, then
 * Settings'), else High. A level the model lacks becomes the nearest one below it (Extra high on
 * Opus 4.6 runs at High, Codex's Ultra at Max, its Minimal at Low). Undefined for a model that takes no effort.
 */
export function runEffort(model: string, ...picks: (string | undefined)[]): Effort | undefined {
  const levels = effortsFor(model)
  if (!levels.length) return undefined
  return nearestEffort(levels, picks.find(isAnyEffort) ?? DEFAULT_EFFORT)
}

/**
 * What a picker stores when `picked` is chosen: nothing when it is what would run without a pick,
 * so the task (or Settings) follows the level above it again.
 */
export function pickedEffort<T extends AnyEffort>(picked: T, fallback: AnyEffort | undefined): T | undefined {
  return picked === fallback ? undefined : picked
}

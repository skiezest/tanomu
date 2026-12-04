import type { Status } from './types'

/**
 * A step of a codebase's own process (its AGENTS.md / CLAUDE.md and skills),
 * offered as a checkpoint column: an agent column with instructions that every
 * task passes on its way to Review (see shared/columns.ts).
 */
export interface ColumnSuggestion {
  /** Column name, one to three words ("PR media"). */
  name: string
  /** What the agent must do to pass the column, in the column's own words. */
  instructions: string
  /** Files the step comes from, relative to the repo. */
  sources: string[]
  /** One line on why the step matters, for the user deciding whether to add it. */
  why?: string
}

const MAX_SUGGESTIONS = 6

/** Reads the analysis agent's answer: the last JSON object in its text with a `columns` array. */
export function parseSuggestions(text: string): ColumnSuggestion[] {
  const fenced = [...text.matchAll(/```(?:json)?\s*([\s\S]*?)```/g)].map((m) => m[1])
  const candidates = [...fenced.reverse(), text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)]
  for (const candidate of candidates) {
    try {
      const value = JSON.parse(candidate) as { columns?: unknown }
      if (Array.isArray(value.columns)) return value.columns.map(toSuggestion).filter((s): s is ColumnSuggestion => !!s).slice(0, MAX_SUGGESTIONS)
    } catch {
      // Not this one; try the next candidate.
    }
  }
  throw new Error('The process scan did not return any columns.')
}

function toSuggestion(value: unknown): ColumnSuggestion | undefined {
  if (!value || typeof value !== 'object') return undefined
  const { name, instructions, sources, why } = value as Record<string, unknown>
  if (typeof name !== 'string' || !name.trim() || typeof instructions !== 'string' || !instructions.trim()) return undefined
  return {
    name: name.trim().slice(0, 40),
    instructions: instructions.trim(),
    sources: Array.isArray(sources) ? sources.filter((s): s is string => typeof s === 'string') : [],
    why: typeof why === 'string' && why.trim() ? why.trim() : undefined,
  }
}

/** A name compared loosely: "PR media" and "pr-media" are the same column. */
export const columnKey = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]+/g, '')

/** The suggestions the board doesn't have yet and the user hasn't turned down. */
export function openSuggestions(suggestions: readonly ColumnSuggestion[], statuses: readonly Pick<Status, 'name'>[], dismissed: readonly string[] = []): ColumnSuggestion[] {
  const taken = new Set([...statuses.map((s) => columnKey(s.name)), ...dismissed.map(columnKey)])
  return suggestions.filter((s) => !taken.has(columnKey(s.name)))
}

/**
 * Where new checkpoint columns go: after the last agent column, before Needs you
 * and Review, in the order given, so finished work passes them in process order.
 */
export function withCheckpoints(statuses: readonly Status[], added: readonly Status[]): Status[] {
  const lastAgentColumn = statuses.findLastIndex((s) => s.category === 'active')
  const firstAfterWork = statuses.findIndex((s) => s.category === 'input' || s.category === 'review' || s.category === 'done')
  const at = lastAgentColumn >= 0 ? lastAgentColumn + 1 : firstAfterWork >= 0 ? firstAfterWork : statuses.length
  return [...statuses.slice(0, at), ...added, ...statuses.slice(at)]
}

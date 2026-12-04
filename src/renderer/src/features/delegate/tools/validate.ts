import type { DelegateUpdateMode } from '@shared/delegate-updates'
import type { SettingsEdit } from '@shared/delegate-tools'
import { DEFAULT_EFFORT, effortLabel, type Effort } from '@shared/effort'
import { ACCENTS, normalizePermissionMode, type AccentName, type Settings, type Status, type StatusCategory } from '@shared/types'

/**
 * Checks on what the Delegate asks for, against the workspace as it is. The MCP
 * server already checked the shapes; these check the meaning (does that status
 * exist, is the key free, would the board lose a column agents need). Pure.
 */

export type Checked<T> = { ok: true; value: T } | { ok: false; error: string }

/* ───────── Names ───────── */

export const sameName = (a: string, b: string | undefined) => a.trim().localeCompare((b ?? '').trim(), undefined, { sensitivity: 'accent' }) === 0

/** By name, ignoring case; else the only one whose name starts with it ("mobile" finds "Mobile app"). */
export function findByName<T extends { name: string }>(items: readonly T[], name: string | undefined): T | undefined {
  if (!name?.trim()) return undefined
  const exact = items.find((item) => sameName(item.name, name))
  if (exact) return exact
  const lower = name.trim().toLowerCase()
  const prefixed = items.filter((item) => item.name.toLowerCase().startsWith(lower))
  return prefixed.length === 1 ? prefixed[0] : undefined
}

export const namesOf = (items: readonly { name: string }[]) => items.map((item) => `"${item.name}"`).join(', ') || 'none'

/** "scp-12" → { projectKey: "SCP", number: 12 }. */
export function parseTaskKey(key: string): { projectKey: string; number: number } | undefined {
  const match = /^\s*([a-z][a-z0-9]*)-(\d+)\s*$/i.exec(key)
  return match ? { projectKey: match[1].toUpperCase(), number: Number(match[2]) } : undefined
}

/* ───────── Projects ───────── */

const KEY = /^[A-Z][A-Z0-9]{0,4}$/

/** A project key: 1 to 5 letters or digits starting with a letter, unused by other projects. */
export function checkProjectKey(raw: string, taken: readonly string[]): Checked<string> {
  const key = raw.trim().toUpperCase()
  if (!KEY.test(key)) return { ok: false, error: `"${raw}" can't be a project key: use 1 to 5 letters or digits, starting with a letter.` }
  if (taken.some((other) => other.toUpperCase() === key)) return { ok: false, error: `The key ${key} is already used by another project.` }
  return { ok: true, value: key }
}

/** A key from a project name, as the New project dialog makes it: "Mobile app" → "MOB". */
export function deriveKey(name: string, taken: readonly string[]): string {
  const letters = name.replace(/[^a-z]/gi, '').toUpperCase() || 'P'
  const base = letters.slice(0, 3)
  if (!taken.includes(base)) return base
  for (let n = 2; n < 100; n++) if (!taken.includes(`${base.slice(0, 3)}${n}`)) return `${base.slice(0, 3)}${n}`
  return base
}

export const isAccent = (color: string | undefined): color is AccentName => !!color && (ACCENTS as readonly string[]).includes(color)

/* ───────── Statuses ───────── */

/** Categories agents move cards into: a board needs at least one status in each. */
export const REQUIRED_CATEGORIES: readonly StatusCategory[] = ['backlog', 'active', 'input', 'review', 'done']

/** Why a status can't lose its place in its category, if it can't. */
export function lastOfCategory(statuses: readonly Status[], statusId: string, nextCategory?: StatusCategory): string | undefined {
  const status = statuses.find((s) => s.id === statusId)
  if (!status || !REQUIRED_CATEGORIES.includes(status.category) || nextCategory === status.category) return undefined
  const others = statuses.filter((s) => s.id !== statusId && s.category === status.category)
  return others.length ? undefined : `"${status.name}" is the board's only ${status.category} status, and agents move cards there. Add another ${status.category} status first.`
}

/** The order of status ids with one moved to a 1-based position. */
export function moveTo<T>(items: readonly T[], item: T, position: number): T[] {
  const rest = items.filter((x) => x !== item)
  const at = Math.min(rest.length, Math.max(0, Math.round(position) - 1))
  return [...rest.slice(0, at), item, ...rest.slice(at)]
}

/* ───────── Mind map notes ───────── */

/** A note path inside a map: relative, no "..", ending in .md. */
export function checkNotePath(raw: string | undefined): Checked<string> {
  const path = (raw ?? '').trim().replace(/^\.?\/+/, '')
  if (!path) return { ok: false, error: 'Give the note a path, like "decisions.md".' }
  if (path.split('/').some((part) => part === '..' || part === '')) return { ok: false, error: `"${raw}" is not a path inside the map.` }
  return { ok: true, value: /\.md$/i.test(path) ? path : `${path}.md` }
}

/* ───────── Settings ───────── */

export interface SettingChange {
  /** "Theme: Dark → Light". */
  summary: string
  patch: Partial<Settings>
  /** The patch that puts it back. */
  revert: Partial<Settings>
  /** Needs the user's confirmation before it applies. */
  danger: boolean
}

const THEMES: Record<Settings['theme'], string> = { dark: 'Dark', light: 'Light', system: 'System' }
const PROVIDERS = { claude: 'Claude Code', codex: 'OpenAI Codex' } as const
const PERMISSIONS: Record<Settings['permissionMode'], string> = {
  ask: 'Ask for approval',
  auto: 'Auto',
  full: 'Full autonomy',
}

export const UPDATE_MODES: Record<DelegateUpdateMode, string> = { mine: 'Tasks it follows', all: 'Every task', off: 'Off' }

const shown = (value: string | undefined, empty = 'Default') => (value?.trim() ? value.trim() : empty)
/** Stored efforts: empty is High for tasks, and "Same as tasks" for the Delegate. */
const taskEffort = (value: Effort | undefined) => effortLabel(value ?? DEFAULT_EFFORT)
const delegateEffort = (value: Effort | undefined) => (value ? effortLabel(value) : 'Same as tasks')

/** Each setting the edit actually changes, with how to show it and how to undo it. */
export function settingsChanges(current: Settings, edit: SettingsEdit): SettingChange[] {
  const changes: SettingChange[] = []
  const add = (label: string, from: string, to: string, patch: Partial<Settings>, revert: Partial<Settings>, danger = false) => {
    if (from !== to) changes.push({ summary: `${label}: ${from} → ${to}`, patch, revert, danger })
  }

  if (edit.theme) add('Theme', THEMES[current.theme], THEMES[edit.theme], { theme: edit.theme }, { theme: current.theme })
  if (edit.provider) {
    const from = current.provider ?? 'claude'
    add('Agents run on', PROVIDERS[from], PROVIDERS[edit.provider], { provider: edit.provider }, { provider: current.provider })
  }
  if (edit.claudeModel !== undefined) {
    add('Claude model', shown(current.model), shown(edit.claudeModel), { model: edit.claudeModel.trim() || undefined }, { model: current.model })
  }
  if (edit.codexModel !== undefined) {
    add('Codex model', shown(current.codexModel), shown(edit.codexModel), { codexModel: edit.codexModel.trim() || undefined }, { codexModel: current.codexModel })
  }
  if (edit.permissionMode) {
    const danger = edit.permissionMode === 'full'
    add('Agent permissions', PERMISSIONS[normalizePermissionMode(current.permissionMode)], PERMISSIONS[edit.permissionMode], { permissionMode: edit.permissionMode }, { permissionMode: current.permissionMode }, danger)
  }
  if (edit.effort !== undefined) {
    // High is stored as nothing, as the model menu and Settings store it, so it stays the default.
    const to = edit.effort === DEFAULT_EFFORT ? undefined : edit.effort || undefined
    add('Effort', taskEffort(current.effort), taskEffort(to), { effort: to }, { effort: current.effort })
  }
  if (edit.delegateEffort !== undefined) {
    const to = edit.delegateEffort || undefined
    add('Delegate effort', delegateEffort(current.delegateEffort), delegateEffort(to), { delegateEffort: to }, { delegateEffort: current.delegateEffort })
  }
  if (edit.guide) {
    const hidden = edit.guide === 'hide'
    const was = !!current.guide?.dismissed
    add('Getting-started guide', was ? 'Hidden' : 'Shown', hidden ? 'Hidden' : 'Shown', { guide: { ...current.guide, dismissed: hidden } }, { guide: current.guide })
  }
  if (edit.delegateUpdates) {
    add('Delegate updates', UPDATE_MODES[current.delegateUpdates ?? 'mine'], UPDATE_MODES[edit.delegateUpdates], { delegateUpdates: edit.delegateUpdates }, { delegateUpdates: current.delegateUpdates })
  }
  return changes
}

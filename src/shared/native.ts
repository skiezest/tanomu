import type { ID } from './types'

/**
 * What the Mac shows for Scop outside its window: the menu bar, the Dock, the window's
 * title. The app keeps it current by sending a NativeState; the menu bar and the Dock
 * answer with the id of a command (src/renderer/src/app/commands.ts) to run.
 */
export interface NativeState {
  /** Every command the menu bar may show: whether it can run right now, and its shortcut when the menu can show one. */
  commands: Record<string, { enabled: boolean; accelerator?: string }>
  /** What the Show/Hide items in View say. `list`: the board shows its tasks as a list. `properties`: a task's properties are open over a view too narrow to show them beside it. `graph`: a map's graph is in view. */
  showing: { sidebar: boolean; delegate: boolean; stage: boolean; list?: boolean; properties?: boolean; graph?: boolean }
  theme: 'dark' | 'light' | 'system'
  /** The Go menu's project list. */
  projects: { id: ID; name: string }[]
  activeProjectId: ID
  /** The active project's finished tasks skip Review: the tick on File › Skip Review. */
  skipReview?: boolean
  /** The window's title: what Mission Control and the Window menu call it. */
  title: string
  /** The active project's folder: the window's represented file, and an entry in Open Recent. */
  folder?: string
  /** How many things wait on the user (permissions, questions, reviews): the Dock badge. */
  waiting: number
  /** What File › Share hands to the share sheet: the open task's pull request. */
  share?: { title: string; url: string }
}

/** A menu bar or Dock menu choice: a command id, and for the few that take one, its argument (a project id, a theme). */
export interface NativeCommand {
  id: string
  arg?: string
}

const KEYS: Record<string, string> = {
  enter: 'Enter',
  escape: 'Esc',
  backspace: 'Backspace',
  delete: 'Delete',
  tab: 'Tab',
  space: 'Space',
  up: 'Up',
  down: 'Down',
  left: 'Left',
  right: 'Right',
}
const MODIFIERS: Record<string, string> = { mod: 'CmdOrCtrl', ctrl: 'Ctrl', alt: 'Alt', shift: 'Shift' }

/**
 * A binding ("mod+shift+j") as an Electron accelerator ("CmdOrCtrl+Shift+J"). Only chords
 * with ⌘ or ⌃ get one: a menu shortcut fires wherever the keyboard is, so a bare "c" or a
 * sequence like "g b" would run while you type. Those stay with the app's own key handling.
 */
export function acceleratorFor(binding: string | undefined): string | undefined {
  if (!binding || binding.includes(' ')) return undefined
  // "mod++" is ⌘ and the plus key.
  const parts = binding.endsWith('++') ? [...binding.slice(0, -2).split('+'), '+'] : binding.split('+')
  const key = parts.pop()
  if (!key || !parts.some((part) => part === 'mod' || part === 'ctrl')) return undefined
  if (!parts.every((part) => part in MODIFIERS)) return undefined
  const name = KEYS[key] ?? (key === '+' ? 'Plus' : key.length === 1 ? key.toUpperCase() : /^f\d{1,2}$/.test(key) ? key.toUpperCase() : undefined)
  if (!name) return undefined
  return [...parts.map((part) => MODIFIERS[part]), name].join('+')
}

/** The first of a command's bindings the menu can show: its own, else its fixed alternate (⌘N beside C). */
export function menuAccelerator(binding: string | undefined, alternate: string | undefined): string | undefined {
  return acceleratorFor(binding) ?? acceleratorFor(alternate)
}

/** The Dock badge: the count, capped the way Mail and Messages cap theirs; nothing when nothing waits. */
export function badgeLabel(waiting: number): string {
  if (waiting <= 0) return ''
  return waiting > 99 ? '99+' : String(waiting)
}

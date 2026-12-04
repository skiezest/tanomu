/**
 * Keyboard binding helpers. Bindings are strings: "mod+k", "shift+enter", or
 * sequences of chords separated by a space, Linear style: "g b".
 * "mod" is ⌘ on macOS and Ctrl elsewhere.
 */

export const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)

const symbols: Record<string, string> = {
  mod: isMac ? '⌘' : 'Ctrl',
  shift: '⇧',
  alt: isMac ? '⌥' : 'Alt',
  ctrl: isMac ? '⌃' : 'Ctrl',
  enter: '↵',
  escape: 'Esc',
  backspace: '⌫',
  up: '↑',
  down: '↓',
  left: '←',
  right: '→',
  space: 'Space',
  tab: '⇥',
}

export function formatShortcut(chord: string): string[] {
  return chord.split('+').map((key) => symbols[key] ?? key.toUpperCase())
}

/** Normalises a KeyboardEvent into a chord string comparable with bindings. */
export function chordFromEvent(event: KeyboardEvent): string {
  const parts: string[] = []
  if (isMac ? event.metaKey : event.ctrlKey) parts.push('mod')
  if (isMac && event.ctrlKey) parts.push('ctrl')
  if (event.altKey) parts.push('alt')
  const key = keyName(event)
  // "?" is typed with shift, so the binding "?" names the shift already.
  if (event.shiftKey && key !== '?') parts.push('shift')
  parts.push(key)
  return parts.join('+')
}

function keyName(event: KeyboardEvent): string {
  const { key, code } = event
  if (key === ' ') return 'space'
  if (key === 'ArrowUp') return 'up'
  if (key === 'ArrowDown') return 'down'
  if (key === 'ArrowLeft') return 'left'
  if (key === 'ArrowRight') return 'right'
  // With alt held, `key` is a special character on macOS; fall back to the physical key.
  if (code.startsWith('Key')) return code.slice(3).toLowerCase()
  if (code.startsWith('Digit')) return code.slice(5)
  // With shift held, `key` is { or }; bindings name the key itself ("mod+shift+]").
  if (code === 'BracketLeft') return '['
  if (code === 'BracketRight') return ']'
  if (key === '?' ) return '?'
  return key.toLowerCase()
}

/** True when the event target is a text field, where single-key shortcuts must not fire. */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return target.isContentEditable || target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || !!target.closest('.cm-editor')
}

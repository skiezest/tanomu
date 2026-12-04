import { MODIFIER } from './cdp'

/** A key press, ready for CDP Input.dispatchKeyEvent (keyDown, then keyUp). */
export interface KeyPress {
  key: string
  code: string
  windowsVirtualKeyCode: number
  modifiers: number
  /** The character it types, if any (only without ctrl/meta, which make it a shortcut). */
  text?: string
}

const NAMED: Record<string, { key: string; code: string; keyCode: number; text?: string }> = {
  enter: { key: 'Enter', code: 'Enter', keyCode: 13, text: '\r' },
  return: { key: 'Enter', code: 'Enter', keyCode: 13, text: '\r' },
  tab: { key: 'Tab', code: 'Tab', keyCode: 9 },
  escape: { key: 'Escape', code: 'Escape', keyCode: 27 },
  esc: { key: 'Escape', code: 'Escape', keyCode: 27 },
  backspace: { key: 'Backspace', code: 'Backspace', keyCode: 8 },
  delete: { key: 'Delete', code: 'Delete', keyCode: 46 },
  space: { key: ' ', code: 'Space', keyCode: 32, text: ' ' },
  arrowup: { key: 'ArrowUp', code: 'ArrowUp', keyCode: 38 },
  arrowdown: { key: 'ArrowDown', code: 'ArrowDown', keyCode: 40 },
  arrowleft: { key: 'ArrowLeft', code: 'ArrowLeft', keyCode: 37 },
  arrowright: { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39 },
  up: { key: 'ArrowUp', code: 'ArrowUp', keyCode: 38 },
  down: { key: 'ArrowDown', code: 'ArrowDown', keyCode: 40 },
  left: { key: 'ArrowLeft', code: 'ArrowLeft', keyCode: 37 },
  right: { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39 },
  home: { key: 'Home', code: 'Home', keyCode: 36 },
  end: { key: 'End', code: 'End', keyCode: 35 },
  pageup: { key: 'PageUp', code: 'PageUp', keyCode: 33 },
  pagedown: { key: 'PageDown', code: 'PageDown', keyCode: 34 },
}

const MODIFIER_NAMES: Record<string, number> = {
  alt: MODIFIER.alt,
  option: MODIFIER.alt,
  ctrl: MODIFIER.ctrl,
  control: MODIFIER.ctrl,
  meta: MODIFIER.meta,
  cmd: MODIFIER.meta,
  command: MODIFIER.meta,
  shift: MODIFIER.shift,
}

/**
 * Parses a key as agents write it: "Enter", "Tab", "ArrowDown", "a",
 * "Meta+A", "ctrl+shift+tab", "F5". Throws on anything it can't press.
 */
export function parseKey(input: string): KeyPress {
  const parts = input.trim().split(/\s*\+\s*/).filter(Boolean)
  // "+" on its own, or "shift++".
  if (input.trim().endsWith('++') || input.trim() === '+') parts.push('+')
  const name = parts.pop()
  if (!name) throw new Error('Name a key to press, like "Enter" or "Meta+A".')

  let modifiers = 0
  for (const part of parts) {
    const bit = MODIFIER_NAMES[part.toLowerCase()]
    if (bit === undefined) throw new Error(`Unknown modifier "${part}". Use Meta, Ctrl, Alt or Shift.`)
    modifiers |= bit
  }
  const shortcut = (modifiers & (MODIFIER.ctrl | MODIFIER.meta)) !== 0

  const named = NAMED[name.toLowerCase()]
  if (named) {
    return { key: named.key, code: named.code, windowsVirtualKeyCode: named.keyCode, modifiers, ...(named.text && !shortcut ? { text: named.text } : {}) }
  }
  const fn = /^f(\d{1,2})$/i.exec(name)
  if (fn && Number(fn[1]) >= 1 && Number(fn[1]) <= 12) {
    const n = Number(fn[1])
    return { key: `F${n}`, code: `F${n}`, windowsVirtualKeyCode: 111 + n, modifiers }
  }
  if ([...name].length === 1) return character(name, modifiers, shortcut)
  throw new Error(`Unknown key "${name}". Use a single character or a name like Enter, Tab, Escape, Backspace, ArrowDown.`)
}

function character(char: string, modifiers: number, shortcut: boolean): KeyPress {
  const upper = char.toUpperCase()
  const letter = /^[A-Z]$/.test(upper)
  const digit = /^\d$/.test(char)
  const shifted = (modifiers & MODIFIER.shift) !== 0
  // A bare "A" types a capital; with modifiers the letter names the key ("Meta+A" is ⌘a).
  const key = letter ? (shifted || (modifiers === 0 && char === upper) ? upper : upper.toLowerCase()) : char
  return {
    key,
    code: letter ? `Key${upper}` : digit ? `Digit${char}` : '',
    windowsVirtualKeyCode: letter || digit ? upper.charCodeAt(0) : 0,
    modifiers,
    ...(shortcut ? {} : { text: key }),
  }
}

/** A key the user pressed on the Stage (from a DOM KeyboardEvent) as a CDP key press. */
export function keyFromEvent(input: { key: string; code?: string; text?: string; modifiers?: number }): KeyPress {
  const modifiers = input.modifiers ?? 0
  const named = NAMED[input.key.toLowerCase()]
  const shortcut = (modifiers & (MODIFIER.ctrl | MODIFIER.meta)) !== 0
  if (named) {
    return { key: named.key, code: input.code || named.code, windowsVirtualKeyCode: named.keyCode, modifiers, ...(named.text && !shortcut ? { text: named.text } : {}) }
  }
  if ([...input.key].length === 1) {
    const press = character(input.key, modifiers, shortcut)
    return { ...press, key: input.key, code: input.code || press.code, ...(shortcut ? {} : { text: input.text ?? input.key }) }
  }
  return { key: input.key, code: input.code ?? '', windowsVirtualKeyCode: 0, modifiers }
}

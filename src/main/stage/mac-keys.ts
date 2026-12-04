/**
 * Key presses for Mac windows: "cmd+shift+v", "Return", "ctrl+c" become the
 * macOS virtual key code and CGEventFlags the window-control helper posts.
 * Pure; see mac-keys.test.ts.
 */

/** CGEventFlags bits. */
export const MAC_FLAGS = { shift: 0x20000, control: 0x40000, option: 0x80000, command: 0x100000, fn: 0x800000 } as const

const MODIFIERS: Record<string, keyof typeof MAC_FLAGS> = {
  cmd: 'command',
  command: 'command',
  meta: 'command',
  super: 'command',
  '⌘': 'command',
  shift: 'shift',
  '⇧': 'shift',
  alt: 'option',
  opt: 'option',
  option: 'option',
  '⌥': 'option',
  ctrl: 'control',
  control: 'control',
  '⌃': 'control',
  fn: 'fn',
}

/** Carbon kVK_* codes for named keys. */
const NAMED: Record<string, number> = {
  return: 36,
  enter: 36,
  tab: 48,
  space: 49,
  delete: 51,
  backspace: 51,
  escape: 53,
  esc: 53,
  forwarddelete: 117,
  home: 115,
  end: 119,
  pageup: 116,
  pagedown: 121,
  left: 123,
  arrowleft: 123,
  right: 124,
  arrowright: 124,
  down: 125,
  arrowdown: 125,
  up: 126,
  arrowup: 126,
  f1: 122,
  f2: 120,
  f3: 99,
  f4: 118,
  f5: 96,
  f6: 97,
  f7: 98,
  f8: 100,
  f9: 101,
  f10: 109,
  f11: 103,
  f12: 111,
}

/** Codes of the keys that type these characters on a US (ANSI) keyboard. */
const CHARACTERS: Record<string, number> = {
  a: 0, s: 1, d: 2, f: 3, h: 4, g: 5, z: 6, x: 7, c: 8, v: 9, b: 11, q: 12, w: 13, e: 14, r: 15, y: 16, t: 17,
  '1': 18, '2': 19, '3': 20, '4': 21, '6': 22, '5': 23, '=': 24, '9': 25, '7': 26, '-': 27, '8': 28, '0': 29,
  ']': 30, o: 31, u: 32, '[': 33, i: 34, p: 35, l: 37, j: 38, "'": 39, k: 40, ';': 41, '\\': 42, ',': 43,
  '/': 44, n: 45, m: 46, '.': 47, '`': 50,
}

const SYMBOLS: [keyof typeof MAC_FLAGS, string][] = [
  ['control', '⌃'],
  ['option', '⌥'],
  ['shift', '⇧'],
  ['command', '⌘'],
]

export interface MacKey {
  keyCode: number
  flags: number
  /** How a Mac writes it: ⌘⇧V, ⌃C, Return. */
  label: string
}

/** Parses a key or shortcut. Throws with the accepted forms when it can't. */
export function parseMacKey(input: string): MacKey {
  const parts = input
    .trim()
    .split(/\s*\+\s*/)
    .filter(Boolean)
  if (!parts.length) throw new Error(KEY_HELP)
  const keyName = parts[parts.length - 1]
  let flags = 0
  for (const part of parts.slice(0, -1)) {
    const modifier = MODIFIERS[part.toLowerCase()]
    if (!modifier) throw new Error(`Unknown modifier "${part}". ${KEY_HELP}`)
    flags |= MAC_FLAGS[modifier]
  }
  const lower = keyName.toLowerCase()
  const keyCode = NAMED[lower] ?? CHARACTERS[lower]
  if (keyCode === undefined) throw new Error(`Unknown key "${keyName}". ${KEY_HELP}`)
  const name = NAMED[lower] !== undefined ? capitalize(lower === 'esc' ? 'escape' : lower) : keyName.toUpperCase()
  const label = SYMBOLS.filter(([flag]) => flags & MAC_FLAGS[flag])
    .map(([, symbol]) => symbol)
    .join('')
  return { keyCode, flags, label: `${label}${name}` }
}

const KEY_HELP = 'Use a key like "Return", "Tab", "Escape", "Down", "F5" or "a", with modifiers joined by +: "cmd+v", "cmd+shift+4", "ctrl+c".'

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** CDP's modifier bits, which the Stage sends with the user's keys (see src/main/stage/cdp.ts). */
const INPUT_BITS: [number, keyof typeof MAC_FLAGS][] = [
  [1, 'option'],
  [2, 'control'],
  [4, 'command'],
  [8, 'shift'],
]

/**
 * A key the user pressed on the Stage, for a Mac window: plain characters are
 * typed as text (so any keyboard layout works), anything else is pressed as a key.
 */
export function macKeyFromInput(input: { key: string; text?: string; modifiers?: number }): { text: string } | { key: MacKey } | undefined {
  const bits = input.modifiers ?? 0
  const shortcut = bits & ~8
  if (!shortcut && input.text && [...input.text].length === 1 && input.text >= ' ') return { text: input.text }
  const name = input.key === ' ' ? 'space' : input.key
  const modifiers = INPUT_BITS.filter(([bit]) => bits & bit).map(([, flag]) => flag)
  try {
    return { key: parseMacKey([...modifiers, name].join('+')) }
  } catch {
    return undefined
  }
}

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chordFromEvent, isMac } from './keys'

/** A keydown as the browser reports it; only the fields chordFromEvent reads. */
const press = (key: string, code: string, mods: { mod?: boolean; shift?: boolean; alt?: boolean } = {}) =>
  ({
    key,
    code,
    metaKey: isMac && !!mods.mod,
    ctrlKey: !isMac && !!mods.mod,
    altKey: !!mods.alt,
    shiftKey: !!mods.shift,
  }) as KeyboardEvent

test('⌘1–9 read as mod plus the digit', () => {
  assert.equal(chordFromEvent(press('1', 'Digit1', { mod: true })), 'mod+1')
  assert.equal(chordFromEvent(press('9', 'Digit9', { mod: true })), 'mod+9')
})

test('a digit is read from the physical key, so layouts that need shift for digits still match', () => {
  // AZERTY: the 1 key types "&" without shift.
  assert.equal(chordFromEvent(press('&', 'Digit1', { mod: true })), 'mod+1')
})

test('"?" is typed with shift, and still matches the "?" binding', () => {
  assert.equal(chordFromEvent(press('?', 'Slash', { shift: true })), '?')
})

test('shift is kept for every other key', () => {
  assert.equal(chordFromEvent(press('E', 'KeyE', { shift: true })), 'shift+e')
  assert.equal(chordFromEvent(press('j', 'KeyJ', { mod: true, shift: true })), 'mod+shift+j')
})

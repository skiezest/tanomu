import assert from 'node:assert/strict'
import { test } from 'node:test'
import { MAC_FLAGS, macKeyFromInput, parseMacKey } from './mac-keys'

test('named keys map to macOS virtual key codes', () => {
  assert.deepEqual(parseMacKey('Return'), { keyCode: 36, flags: 0, label: 'Return' })
  assert.equal(parseMacKey('enter').keyCode, 36)
  assert.deepEqual(parseMacKey('Esc'), { keyCode: 53, flags: 0, label: 'Escape' })
  assert.equal(parseMacKey('ArrowDown').keyCode, 125)
  assert.equal(parseMacKey('F5').keyCode, 96)
})

test('shortcuts combine modifiers in any spelling and read like a Mac menu', () => {
  assert.deepEqual(parseMacKey('cmd+v'), { keyCode: 9, flags: MAC_FLAGS.command, label: '⌘V' })
  assert.deepEqual(parseMacKey('Meta+Shift+4'), { keyCode: 21, flags: MAC_FLAGS.command | MAC_FLAGS.shift, label: '⇧⌘4' })
  assert.equal(parseMacKey('ctrl + c').flags, MAC_FLAGS.control)
  assert.equal(parseMacKey('option+cmd+escape').label, '⌥⌘Escape')
})

test('unknown keys and modifiers explain the accepted forms', () => {
  assert.throws(() => parseMacKey('hyper+a'), /Unknown modifier "hyper"/)
  assert.throws(() => parseMacKey('cmd+launch'), /Unknown key "launch"/)
  assert.throws(() => parseMacKey('  '), /Use a key like/)
})

test("the user's keys on the Stage type text, or press keys and shortcuts", () => {
  assert.deepEqual(macKeyFromInput({ key: 'a', text: 'a' }), { text: 'a' })
  assert.deepEqual(macKeyFromInput({ key: 'A', text: 'A', modifiers: 8 }), { text: 'A' })
  assert.deepEqual(macKeyFromInput({ key: 'Enter', text: '\r' }), { key: { keyCode: 36, flags: 0, label: 'Enter' } })
  assert.deepEqual(macKeyFromInput({ key: 'v', text: 'v', modifiers: 4 }), { key: { keyCode: 9, flags: MAC_FLAGS.command, label: '⌘V' } })
  assert.equal(macKeyFromInput({ key: 'Unidentified' }), undefined)
})

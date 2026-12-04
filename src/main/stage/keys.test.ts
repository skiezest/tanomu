import assert from 'node:assert/strict'
import { test } from 'node:test'
import { MODIFIER } from './cdp'
import { keyFromEvent, parseKey } from './keys'

test('named keys carry their code, key code and the text they type', () => {
  assert.deepEqual(parseKey('Enter'), { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, modifiers: 0, text: '\r' })
  assert.deepEqual(parseKey('arrowdown'), { key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40, modifiers: 0 })
  assert.equal(parseKey('Esc').key, 'Escape')
  assert.equal(parseKey('F5').windowsVirtualKeyCode, 116)
})

test('modifiers combine, in any spelling, and shortcuts type no text', () => {
  const selectAll = parseKey('Meta+A')
  assert.equal(selectAll.key, 'a')
  assert.equal(selectAll.code, 'KeyA')
  assert.equal(selectAll.modifiers, MODIFIER.meta)
  assert.equal(selectAll.text, undefined)
  assert.equal(parseKey('ctrl + shift + tab').modifiers, MODIFIER.ctrl | MODIFIER.shift)
  assert.equal(parseKey('cmd+Enter').text, undefined)
})

test('single characters type themselves', () => {
  assert.deepEqual(parseKey('a'), { key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 0, text: 'a' })
  assert.equal(parseKey('A').text, 'A')
  assert.equal(parseKey('Shift+a').key, 'A')
  assert.equal(parseKey('7').code, 'Digit7')
  assert.equal(parseKey('/').text, '/')
  assert.equal(parseKey('Shift++').key, '+')
})

test('rejects keys it cannot press, with a reason', () => {
  assert.throws(() => parseKey(''), /Name a key/)
  assert.throws(() => parseKey('Hyper+A'), /Unknown modifier/)
  assert.throws(() => parseKey('Launch'), /Unknown key/)
})

test('maps keys pressed on the Stage to key presses', () => {
  assert.deepEqual(keyFromEvent({ key: 'Backspace', code: 'Backspace' }), { key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8, modifiers: 0 })
  assert.equal(keyFromEvent({ key: 'é', code: 'KeyE', text: 'é' }).text, 'é')
  assert.equal(keyFromEvent({ key: 'c', code: 'KeyC', modifiers: MODIFIER.meta }).text, undefined)
  assert.equal(keyFromEvent({ key: 'MediaPlay' }).windowsVirtualKeyCode, 0)
})

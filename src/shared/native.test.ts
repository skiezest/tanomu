import assert from 'node:assert/strict'
import { test } from 'node:test'
import { acceleratorFor, badgeLabel, menuAccelerator } from './native'

test('chords with ⌘ or ⌃ become accelerators', () => {
  assert.equal(acceleratorFor('mod+k'), 'CmdOrCtrl+K')
  assert.equal(acceleratorFor('mod+shift+j'), 'CmdOrCtrl+Shift+J')
  assert.equal(acceleratorFor('mod+enter'), 'CmdOrCtrl+Enter')
  assert.equal(acceleratorFor('mod+left'), 'CmdOrCtrl+Left')
  assert.equal(acceleratorFor('mod+\\'), 'CmdOrCtrl+\\')
  assert.equal(acceleratorFor('mod+,'), 'CmdOrCtrl+,')
  assert.equal(acceleratorFor('mod+shift+]'), 'CmdOrCtrl+Shift+]')
  assert.equal(acceleratorFor('mod+ctrl+f'), 'CmdOrCtrl+Ctrl+F')
  assert.equal(acceleratorFor('mod++'), 'CmdOrCtrl+Plus')
})

test('keys that would fire while typing get no accelerator', () => {
  assert.equal(acceleratorFor('c'), undefined)
  assert.equal(acceleratorFor('?'), undefined)
  assert.equal(acceleratorFor('escape'), undefined)
  assert.equal(acceleratorFor('shift+enter'), undefined)
  assert.equal(acceleratorFor('alt+a'), undefined)
  assert.equal(acceleratorFor('g b'), undefined)
  assert.equal(acceleratorFor(''), undefined)
  assert.equal(acceleratorFor(undefined), undefined)
})

test('keys the menu cannot name get no accelerator', () => {
  assert.equal(acceleratorFor('mod+pagedown'), undefined)
  assert.equal(acceleratorFor('mod+hyper+k'), undefined)
})

test('the menu shows the alternate when the main binding is a bare key', () => {
  assert.equal(menuAccelerator('c', 'mod+n'), 'CmdOrCtrl+N')
  assert.equal(menuAccelerator('mod+left', 'mod+['), 'CmdOrCtrl+Left')
  assert.equal(menuAccelerator(undefined, 'mod+n'), 'CmdOrCtrl+N')
  assert.equal(menuAccelerator('g b', undefined), undefined)
})

test('the badge is empty at zero and capped at 99+', () => {
  assert.equal(badgeLabel(0), '')
  assert.equal(badgeLabel(3), '3')
  assert.equal(badgeLabel(99), '99')
  assert.equal(badgeLabel(120), '99+')
})

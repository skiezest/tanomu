import assert from 'node:assert/strict'
import { test } from 'node:test'
import { agentScale, describeWindow, findWindow, listable, offLimits, toWindowPoint, type MacWindow } from './mac-windows'

const win = (fields: Partial<MacWindow>): MacWindow => ({ id: 1, pid: 10, app: 'App', title: '', x: 0, y: 0, width: 800, height: 600, onScreen: true, ...fields })

const sharing = win({ id: 41, app: 'Screen Sharing', title: 'mac-mini', bundleId: 'com.apple.ScreenSharing', width: 1728, height: 1117 })
const notes = win({ id: 42, app: 'Notes', title: 'Groceries', bundleId: 'com.apple.Notes' })
const notesHidden = win({ id: 43, app: 'Notes', title: 'Ideas', bundleId: 'com.apple.Notes', onScreen: false })
const tooltip = win({ id: 44, app: 'Notes', title: '', width: 64, height: 64 })
const terminal = win({ id: 45, app: 'Terminal', bundleId: 'com.apple.Terminal', title: 'zsh' })

test('terminals, password stores, settings, other agents and Tanomu are off limits', () => {
  assert.match(offLimits(terminal)!, /terminals/)
  assert.match(offLimits({ app: 'Ghostty', bundleId: 'com.mitchellh.ghostty' })!, /terminals/)
  assert.match(offLimits({ app: 'System Settings' })!, /permissions/)
  assert.match(offLimits({ app: 'Passwords', bundleId: 'com.apple.Passwords' })!, /passwords/)
  assert.match(offLimits({ app: 'Tanomu', bundleId: 'app.tanomu.desktop' })!, /Tanomu itself/)
  assert.match(offLimits({ app: 'Scop', bundleId: 'app.scop.desktop' })!, /Tanomu itself/, 'the previous build, under its old name')
  assert.match(offLimits({ app: 'Claude', bundleId: 'com.anthropic.claudefordesktop' })!, /agent/)
  assert.equal(offLimits(sharing), undefined)
})

test('the list leaves out tiny helper windows and untitled hidden ones, visible first', () => {
  const untitledHidden = win({ id: 46, app: 'Finder', onScreen: false })
  assert.deepEqual(
    listable([notesHidden, tooltip, sharing, untitledHidden, notes]).map((w) => w.id),
    [41, 42, 43],
  )
  assert.equal(describeWindow(notesHidden), '43 · Notes “Ideas” · 800×600 · not on screen')
  assert.match(describeWindow(terminal), /off limits: terminals/)
})

test('a window is found by id, app or title, preferring the ones on screen', () => {
  const all = [sharing, notes, notesHidden, tooltip]
  assert.equal(findWindow(all, { window: 41 }).id, 41)
  assert.equal(findWindow(all, { app: 'screen sharing' }).id, 41)
  assert.equal(findWindow(all, { app: 'com.apple.ScreenSharing' }).id, 41)
  assert.equal(findWindow(all, { app: 'Notes' }).id, 42)
  assert.equal(findWindow(all, { app: 'Notes', title: 'ide' }).id, 43)
  assert.throws(() => findWindow(all, { window: 99 }), /No window 99/)
  assert.throws(() => findWindow(all, { app: 'Xcode' }), /No window matches app “Xcode”/)
  assert.throws(() => findWindow(all, {}), /Name the window/)
})

test('several equally good matches ask for an id', () => {
  const two = [notes, win({ id: 47, app: 'Notes', title: 'Groceries 2', bundleId: 'com.apple.Notes' })]
  assert.throws(() => findWindow(two, { app: 'Notes' }), /Several windows match; pass one id:\n42 · Notes/)
  assert.equal(findWindow(two, { title: 'Groceries 2' }).id, 47)
})

test('screenshots shrink big windows to the agent image edge and click points scale back', () => {
  assert.equal(agentScale({ width: 800, height: 600 }), 1)
  assert.equal(agentScale({ width: 2880, height: 1800 }), 0.5)
  assert.deepEqual(toWindowPoint({ x: 100, y: 51 }, 0.5), { x: 200, y: 102 })
  assert.deepEqual(toWindowPoint({ x: 10, y: 10 }, 1440 / 1728), { x: 12, y: 12 })
})

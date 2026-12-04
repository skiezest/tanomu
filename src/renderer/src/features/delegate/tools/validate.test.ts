import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Settings, Status } from '@shared/types'
import { checkNotePath, checkProjectKey, deriveKey, findByName, lastOfCategory, moveTo, parseTaskKey, settingsChanges } from './validate'

const settings: Settings = { theme: 'dark', keybindings: {}, permissionMode: 'auto' }

test('finds things by name, ignoring case, or by a unique start', () => {
  const items = [{ name: 'Mobile app' }, { name: 'Marketing site' }, { name: 'Scop' }]
  assert.equal(findByName(items, 'mobile APP')?.name, 'Mobile app')
  assert.equal(findByName(items, 'mob')?.name, 'Mobile app')
  assert.equal(findByName(items, 'm'), undefined, 'ambiguous')
  assert.equal(findByName(items, ''), undefined)
})

test('reads task keys', () => {
  assert.deepEqual(parseTaskKey(' scp-12 '), { projectKey: 'SCP', number: 12 })
  assert.equal(parseTaskKey('SCP12'), undefined)
})

test('project keys are short, start with a letter and are unique', () => {
  assert.deepEqual(checkProjectKey('mob', ['SCP']), { ok: true, value: 'MOB' })
  assert.equal(checkProjectKey('1AB', []).ok, false)
  assert.equal(checkProjectKey('TOOLONG', []).ok, false)
  assert.equal(checkProjectKey('scp', ['SCP']).ok, false)
  assert.equal(deriveKey('Mobile app', ['SCP']), 'MOB')
  assert.equal(deriveKey('Mobile app', ['MOB']), 'MOB2')
})

test('a board keeps one status in each category agents use', () => {
  const statuses = [
    { id: 'a', name: 'Working', category: 'active' },
    { id: 'b', name: 'Inbox', category: 'backlog' },
    { id: 'c', name: 'Later', category: 'backlog' },
    { id: 'd', name: 'Canceled', category: 'canceled' },
  ] as Status[]
  assert.match(lastOfCategory(statuses, 'a') ?? '', /only active status/)
  assert.equal(lastOfCategory(statuses, 'a', 'active'), undefined, 'keeping the category is fine')
  assert.equal(lastOfCategory(statuses, 'b'), undefined)
  assert.equal(lastOfCategory(statuses, 'd'), undefined, 'canceled is optional')
})

test('moves an item to a 1-based position', () => {
  assert.deepEqual(moveTo(['a', 'b', 'c'], 'c', 1), ['c', 'a', 'b'])
  assert.deepEqual(moveTo(['a', 'b', 'c'], 'a', 9), ['b', 'c', 'a'])
})

test('note paths stay inside the map', () => {
  assert.deepEqual(checkNotePath('decisions'), { ok: true, value: 'decisions.md' })
  assert.deepEqual(checkNotePath('./ios/nav.md'), { ok: true, value: 'ios/nav.md' })
  assert.equal(checkNotePath('../secrets.md').ok, false)
  assert.equal(checkNotePath('').ok, false)
})

test('settings: only real changes, each with its undo', () => {
  const changes = settingsChanges(settings, { theme: 'light', permissionMode: 'auto', claudeModel: 'opus' })
  assert.deepEqual(
    changes.map((c) => c.summary),
    ['Theme: Dark → Light', 'Claude model: Default → opus'],
  )
  assert.deepEqual(changes[0].revert, { theme: 'dark' })
  assert.deepEqual(changes[1].patch, { model: 'opus' })
})

test('settings: full autonomy needs confirmation', () => {
  const [change] = settingsChanges(settings, { permissionMode: 'full' })
  assert.equal(change.danger, true)
  assert.equal(change.summary, 'Agent permissions: Auto → Full autonomy')
})

test('settings: effort, for tasks and for the Delegate, with High as the default it goes back to', () => {
  const [medium] = settingsChanges(settings, { effort: 'medium' })
  assert.equal(medium.summary, 'Effort: High → Medium')
  assert.deepEqual(medium.patch, { effort: 'medium' })
  assert.deepEqual(medium.revert, { effort: undefined })
  // High is the default, so it is stored as nothing; asking for it while it runs is no change.
  assert.deepEqual(settingsChanges(settings, { effort: 'high' }), [])
  const [back] = settingsChanges({ ...settings, effort: 'max' }, { effort: 'high' })
  assert.equal(back.summary, 'Effort: Max → High')
  assert.deepEqual(back.patch, { effort: undefined })
  assert.deepEqual(settingsChanges({ ...settings, effort: 'low' }, { effort: '' })[0].patch, { effort: undefined })

  const [own] = settingsChanges(settings, { delegateEffort: 'low' })
  assert.equal(own.summary, 'Delegate effort: Same as tasks → Low')
  assert.equal(settingsChanges({ ...settings, delegateEffort: 'low' }, { delegateEffort: '' })[0].summary, 'Delegate effort: Low → Same as tasks')
})

test('settings: clearing a model goes back to the default', () => {
  const [change] = settingsChanges({ ...settings, model: 'opus' }, { claudeModel: '' })
  assert.deepEqual(change.patch, { model: undefined })
  assert.equal(change.summary, 'Claude model: opus → Default')
})

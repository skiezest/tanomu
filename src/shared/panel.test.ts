import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PANEL_BRIDGE_CHANNELS, applyPatch, diffSnapshot, panelPosition, type PanelSnapshot } from './panel'
import type { DelegateMessage, Project, Settings, Task } from './types'

const task = (id: string, title = id) => ({ id, title }) as unknown as Task
const message = (id: string, text = '') => ({ id, author: 'user', text, createdAt: '' }) as DelegateMessage

function snapshot(patch: Partial<PanelSnapshot> = {}): PanelSnapshot {
  return {
    projects: [{ id: 'p1' } as Project],
    tasks: [task('a'), task('b'), task('c')],
    delegate: [message('m1', 'hello')],
    delegateHistory: [],
    settings: { theme: 'dark' } as Settings,
    activeProjectId: 'p1',
    turns: {},
    undoable: [],
    confirmable: [],
    ...patch,
  }
}

/** Sends `next` across as the owner would, and returns what the panel ends up holding. */
function across(held: { snapshot: PanelSnapshot; seq: number } | undefined, sent: PanelSnapshot | undefined, next: PanelSnapshot) {
  const patch = diffSnapshot(sent, next, sent && held ? held.seq + 1 : 0)
  assert.ok(patch)
  // What crosses between the pages is a copy, never the owner's own objects.
  const result = applyPatch(held, structuredClone(patch))
  assert.notEqual(result, 'resync')
  return { patch, held: result as { snapshot: PanelSnapshot; seq: number } }
}

test('the first patch is full and gives the panel everything', () => {
  const first = snapshot()
  const { patch, held } = across(undefined, undefined, first)
  assert.equal(patch.full, true)
  assert.deepEqual(held.snapshot, first)
})

test('nothing changed, nothing sent', () => {
  const first = snapshot()
  // A new snapshot is built for every look: same parts, new wrapper, new turns and id lists.
  assert.equal(diffSnapshot(first, { ...first, turns: {}, undoable: [], confirmable: [] }, 1), undefined)
})

test('a task an agent is writing to travels alone, not the whole board', () => {
  const first = snapshot()
  const start = across(undefined, undefined, first)
  const next = { ...first, tasks: [first.tasks[0], task('b', 'renamed'), first.tasks[2]] }
  const { patch, held } = across(start.held, first, next)
  assert.equal(patch.full, undefined)
  assert.equal(patch.set, undefined)
  assert.deepEqual(patch.tasks?.changed.map((t) => t.id), ['b'])
  assert.deepEqual(held.snapshot, next)
})

test('tasks added, removed and reordered arrive in the owner’s order', () => {
  const first = snapshot()
  const start = across(undefined, undefined, first)
  const next = { ...first, tasks: [first.tasks[2], task('d'), first.tasks[0]] }
  const { patch, held } = across(start.held, first, next)
  assert.deepEqual(patch.tasks?.changed.map((t) => t.id), ['d'])
  assert.deepEqual(held.snapshot.tasks.map((t) => t.id), ['c', 'd', 'a'])
})

test('a message, the turn and the undoable changes each travel only when they change', () => {
  const first = snapshot()
  const start = across(undefined, undefined, first)
  const next = { ...first, delegate: [...first.delegate, message('m2', 'from the panel')], turns: { p1: { turnId: 'm2', activity: 'Thinking' } }, undoable: ['c1'] }
  const { patch, held } = across(start.held, first, next)
  assert.deepEqual(Object.keys(patch.set ?? {}).sort(), ['delegate', 'turns', 'undoable'])
  assert.equal(patch.tasks, undefined)
  assert.deepEqual(held.snapshot, next)
})

test("each project's Delegate turn travels, so the panel shows the one of the project you're in", () => {
  const first = snapshot({ turns: { p1: { turnId: 't1', activity: 'Thinking' } } })
  const start = across(undefined, undefined, first)
  const next = { ...first, turns: { p1: { turnId: 't1', activity: 'Reading the board' }, p2: { turnId: 't2', activity: 'Thinking' } } }
  const { patch, held } = across(start.held, first, next)
  assert.deepEqual(Object.keys(patch.set ?? {}), ['turns'])
  assert.deepEqual(held.snapshot.turns, next.turns)
  // The same turns in a new object send nothing.
  assert.equal(diffSnapshot(next, { ...next, turns: { ...next.turns } }, held.seq + 1), undefined)
})

test('a patch that does not follow the last one asks for everything again', () => {
  const first = snapshot()
  const { held } = across(undefined, undefined, first)
  const skipped = diffSnapshot(first, { ...first, activeProjectId: 'p2' }, held.seq + 2)
  assert.equal(applyPatch(held, skipped!), 'resync')
  // So does a patch before any full one, and one naming a task the panel never got.
  assert.equal(applyPatch(undefined, { seq: 1, set: { activeProjectId: 'p2' } }), 'resync')
  assert.equal(applyPatch(held, { seq: held.seq + 1, tasks: { order: ['a', 'zzz'], changed: [] } }), 'resync')
})

test('a full patch starts the count over', () => {
  const first = snapshot()
  const { held } = across(across(undefined, undefined, first).held, first, { ...first, activeProjectId: 'p2' })
  assert.equal(held.seq, 1)
  const again = across(held, undefined, first)
  assert.equal(again.held.seq, 0)
  assert.deepEqual(again.held.snapshot, first)
})

test('the panel sits centred under its icon and stays on the screen', () => {
  const screen = { x: 0, y: 25, width: 1440, height: 875 }
  const size = { width: 380, height: 560 }
  assert.deepEqual(panelPosition({ x: 1000, y: 0, width: 30, height: 24 }, screen, size), { x: 825, y: 30 })
  // An icon near the right edge: the panel keeps its margin instead of hanging off.
  assert.deepEqual(panelPosition({ x: 1400, y: 0, width: 30, height: 24 }, screen, size), { x: 1052, y: 30 })
  // A second display to the left of the main one.
  assert.deepEqual(panelPosition({ x: -1900, y: 0, width: 30, height: 24 }, { x: -1920, y: 25, width: 1920, height: 1055 }, size), { x: -1912, y: 30 })
})

test('the panel’s page may not reach the workspace, agents or the Delegate directly', () => {
  for (const name of PANEL_BRIDGE_CHANNELS) assert.doesNotMatch(name, /^(workspace|agent|delegate|maps|git|pr|stage|native|release|sessions):/)
})

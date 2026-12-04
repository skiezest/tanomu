import assert from 'node:assert/strict'
import { test } from 'node:test'
import { canStep, canStepPage, emptyHistory, move, pageKey, placeExists, step, stepPage, visit, type Histories, type Place } from './history'

const board: Place = { projectId: 'p', view: { kind: 'board' } }
const task: Place = { projectId: 'p', view: { kind: 'task', taskId: 't1' } }
const note: Place = { projectId: 'p', view: { kind: 'maps', mapId: 'm', path: 'a.md' } }
const all = () => true

test('back returns to where you came from, and forward undoes it', () => {
  let history = visit(emptyHistory, board, task)
  history = visit(history, task, note)

  const back = step(history, note, 'back', all)!
  assert.deepEqual(back.place, task)
  const forward = step(back.history, task, 'forward', all)!
  assert.deepEqual(forward.place, note)
  assert.deepEqual(forward.history.back, [board, task])
})

test('visiting somewhere new clears forward history', () => {
  const history = visit(emptyHistory, board, task)
  const back = step(history, task, 'back', all)!
  assert.equal(visit(back.history, board, note).forward.length, 0)
})

test('staying on the same place records nothing', () => {
  assert.equal(visit(emptyHistory, task, { projectId: 'p', view: { kind: 'task', taskId: 't1' } }).back.length, 0)
})

test('back skips places that no longer exist', () => {
  let history = visit(emptyHistory, board, task)
  history = visit(history, task, note)
  const back = step(history, note, 'back', (place) => place.view.kind !== 'task')!
  assert.deepEqual(back.place, board)
})

test('nothing to go back to', () => {
  assert.equal(step(emptyHistory, board, 'back', all), undefined)
})

test('canStep agrees with step: no history, a way back, and only deleted places behind you', () => {
  assert.equal(canStep(emptyHistory, board, 'back', all), false)

  let history = visit(emptyHistory, board, task)
  assert.equal(canStep(history, task, 'back', all), true)
  assert.equal(canStep(history, task, 'forward', all), false)
  assert.equal(canStep(step(history, task, 'back', all)!.history, board, 'forward', all), true)

  history = visit(visit(emptyHistory, task, note), note, board)
  const gone = () => false
  assert.equal(canStep(history, board, 'back', gone), false)
  assert.equal(step(history, board, 'back', gone), undefined)
})

test('canStep ignores the place you are already on', () => {
  assert.equal(canStep({ back: [board], forward: [] }, board, 'back', all), false)
})

test('a place exists while its project, task and map do', () => {
  const workspace = { projects: [{ id: 'p', maps: [{ id: 'm' }] }], tasks: [{ id: 't1' }] }
  assert.equal(placeExists(workspace, board), true)
  assert.equal(placeExists(workspace, task), true)
  assert.equal(placeExists(workspace, note), true)
  assert.equal(placeExists({ ...workspace, tasks: [] }, task), false)
  assert.equal(placeExists({ ...workspace, tasks: [] }, { projectId: 'p', view: { kind: 'review', taskId: 't1' } }), false)
  assert.equal(placeExists({ projects: [{ id: 'p', maps: [] }], tasks: [] }, note), false)
  assert.equal(placeExists({ projects: [{ id: 'p', maps: [] }], tasks: [] }, { projectId: 'p', view: { kind: 'maps' } }), true)
  assert.equal(placeExists({ projects: [], tasks: [] }, board), false)
})

const other: Place = { projectId: 'q', view: { kind: 'board' } }
const otherTask: Place = { projectId: 'q', view: { kind: 'task', taskId: 't2' } }
const review: Place = { projectId: 'p', view: { kind: 'review', taskId: 't1' } }
const maps: Place = { projectId: 'p', view: { kind: 'maps', mapId: 'm' } }

/** Moves through the places in turn, starting from the first. */
const walk = (...places: Place[]) => places.slice(1).reduce<Histories>((histories, to, i) => move(histories, places[i], to), {})

test('a task and its review are steps on the board page; notes are steps on the maps page', () => {
  assert.equal(pageKey(board), pageKey(task))
  assert.equal(pageKey(task), pageKey(review))
  assert.equal(pageKey(maps), pageKey(note))
  assert.notEqual(pageKey(board), pageKey(maps))
  assert.notEqual(pageKey(board), pageKey(other))

  const histories = walk(board, task, review)
  const back = stepPage(histories, review, 'back', all)!
  assert.deepEqual(back.place, task)
  assert.deepEqual(stepPage(back.histories, task, 'back', all)!.place, board)
})

test('switching project adds no step, and back never switches project', () => {
  const histories = walk(board, other)
  assert.equal(canStepPage(histories, other, 'back', all), false)
  assert.equal(stepPage(histories, other, 'back', all), undefined)
  // On returning, the first project's page has nothing behind it either.
  const returned = move(histories, other, board)
  assert.equal(canStepPage(returned, board, 'back', all), false)
})

test("each project keeps its own history: switching away and back keeps your place in it", () => {
  let histories = walk(board, task, other, otherTask)
  histories = move(histories, otherTask, task)
  // Back in p, Back goes to p's board, not to q.
  const back = stepPage(histories, task, 'back', all)!
  assert.deepEqual(back.place, board)
  assert.equal(stepPage(back.histories, board, 'back', all), undefined)
  // And q still has its own step when you return to it.
  histories = move(back.histories, board, otherTask)
  assert.deepEqual(stepPage(histories, otherTask, 'back', all)!.place, other)
})

test('going to another page adds no step there; back on the page you return to goes to where you were', () => {
  let histories = walk(board, task, maps, note)
  assert.deepEqual(stepPage(histories, note, 'back', all)!.place, maps)
  // The maps page starts its own history: going back from it never lands on the board's task.
  assert.equal(canStepPage(walk(board, task, maps), maps, 'back', all), false)

  // Coming back to the board through its segment lands on the board; Back returns to the task you left.
  histories = move(histories, note, board)
  const back = stepPage(histories, board, 'back', all)!
  assert.deepEqual(back.place, task)
  assert.deepEqual(stepPage(back.histories, task, 'back', all)!.place, board)

  // Returning to the very place you left adds nothing and keeps forward.
  let kept = walk(board, task)
  kept = stepPage(kept, task, 'back', all)!.histories
  kept = move(move(kept, board, maps), maps, board)
  assert.equal(canStepPage(kept, board, 'forward', all), true)
})

test('back on a page skips places that are on another page or in another project', () => {
  const histories: Histories = { [pageKey(board)]: { back: [other, maps, board], forward: [] } }
  assert.deepEqual(stepPage(histories, task, 'back', all)!.place, board)
  const stray: Histories = { [pageKey(board)]: { back: [other, maps], forward: [] } }
  assert.equal(canStepPage(stray, task, 'back', all), false)
  assert.equal(stepPage(stray, task, 'back', all), undefined)
})

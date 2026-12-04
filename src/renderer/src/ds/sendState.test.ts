import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sendState } from './sendState'

const idle = { ready: false, working: false, canStop: false, holding: false }

test('empty, it rests: unfilled and not pressable', () => {
  assert.deepEqual(sendState(idle), { stopping: false, queueing: false, filled: false, disabled: true })
})

test('with something to send, it fills and can be pressed', () => {
  assert.deepEqual(sendState({ ...idle, ready: true }), { stopping: false, queueing: false, filled: true, disabled: false })
})

test('right after a send it stays filled while the box is already empty, but cannot be pressed again', () => {
  assert.deepEqual(sendState({ ...idle, holding: true }), { stopping: false, queueing: false, filled: true, disabled: true })
})

test('while work runs it becomes a stop button, if it was given one', () => {
  assert.deepEqual(sendState({ ...idle, working: true, canStop: true }), { stopping: true, queueing: false, filled: false, disabled: false })
  // Typing while it works doesn't turn it back into send.
  assert.deepEqual(sendState({ ...idle, ready: true, working: true, canStop: true }), { stopping: true, queueing: false, filled: false, disabled: false })
})

test('the send that started the work keeps its fill until its arrow is out', () => {
  assert.equal(sendState({ ...idle, working: true, canStop: true, holding: true }).filled, true)
})

test('without a way to stop, running work changes nothing', () => {
  assert.deepEqual(sendState({ ...idle, ready: true, working: true }), sendState({ ...idle, ready: true }))
})

test('where messages queue, typing while work runs turns it into a queue button', () => {
  assert.deepEqual(sendState({ ...idle, ready: true, working: true, canStop: true, queues: true }), { stopping: false, queueing: true, filled: true, disabled: false })
  // Without a way to stop, it queues all the same.
  assert.equal(sendState({ ...idle, ready: true, working: true, queues: true }).queueing, true)
})

test('an empty box still stops the work, even where messages queue', () => {
  assert.deepEqual(sendState({ ...idle, working: true, canStop: true, queues: true }), { stopping: true, queueing: false, filled: false, disabled: false })
})

test('with no work running, queueing changes nothing', () => {
  assert.deepEqual(sendState({ ...idle, ready: true, queues: true }), sendState({ ...idle, ready: true }))
})

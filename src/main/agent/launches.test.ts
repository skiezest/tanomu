import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LaunchCancelled, Launches } from './launches'

test('Stop during a launch unwinds it at its next step and undoes what it set up', async () => {
  const launches = new Launches()
  const launch = launches.begin('t1')
  const undone: string[] = []
  launch.onCancel(() => undone.push('relay'))
  launch.onCancel(() => undone.push('connectors'))
  assert.equal(await launch.step(Promise.resolve(1)), 1)

  let finish!: (value: string) => void
  const slow = launch.step(new Promise<string>((resolve) => (finish = resolve)))
  assert.equal(launches.cancel('t1'), true)
  finish('claude')
  await assert.rejects(slow, LaunchCancelled)
  assert.deepEqual(undone, ['connectors', 'relay'])
  assert.equal(launches.size, 0)
})

test('something set up after the stop is undone at once', () => {
  const launches = new Launches()
  const launch = launches.begin('t1')
  launches.cancel('t1')
  let undone = false
  launch.onCancel(() => (undone = true))
  assert.equal(undone, true)
})

test('a launch that reached its process can no longer be called off', async () => {
  const launches = new Launches()
  const launch = launches.begin('t1')
  let undone = false
  launch.onCancel(() => (undone = true))
  launches.end('t1', launch)
  assert.equal(launches.cancel('t1'), false)
  assert.equal(undone, false)
})

test('a newer launch replaces one still under way; the old one ending leaves the new one pending', () => {
  const launches = new Launches()
  const first = launches.begin('t1')
  const second = launches.begin('t1')
  assert.equal(first.cancelled, true)
  launches.end('t1', first)
  assert.equal(launches.size, 1)
  assert.equal(launches.cancel('t1'), true)
  assert.equal(second.cancelled, true)
})

test('nothing to call off for a task without a launch', () => {
  assert.equal(new Launches().cancel('t1'), false)
})

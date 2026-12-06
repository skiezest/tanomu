import assert from 'node:assert/strict'
import { test } from 'node:test'
import { addStep, duration, workSummary, worthTelling } from './work'

test('keeps each step once, in order, without the idle ones', () => {
  let steps: string[] = []
  for (const step of ['Thinking', 'Reading index.md', 'Reading index.md', 'Searching for “release”', undefined, 'Thinking…']) steps = addStep(steps, step)
  assert.deepEqual(steps, ['Reading index.md', 'Searching for “release”'])
})

test('says how long, what it read and how often it searched', () => {
  assert.equal(workSummary({ ms: 12_400, steps: [], reads: 6, searches: 2 }), 'Worked for 12 s · read 6 notes · searched twice')
  assert.equal(workSummary({ ms: 800, steps: [], reads: 1, searches: 0 }), 'Worked for 1 s · read 1 note')
  assert.equal(duration(65_000), '1 min 5 s')
  assert.equal(duration(120_000), '2 min')
  assert.equal(duration(725_000), '12 min')
})

test('a quick reply that read nothing gets no line', () => {
  assert.equal(worthTelling({ ms: 1500, steps: [], reads: 0, searches: 0 }), false)
  assert.equal(worthTelling({ ms: 1500, steps: [], reads: 0, searches: 1 }), true)
  assert.equal(worthTelling({ ms: 9000, steps: [], reads: 0, searches: 0 }), true)
})

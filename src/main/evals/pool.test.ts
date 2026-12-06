import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runPool } from './pool'

test('the pool runs every item, never more than the limit at once, in order', async () => {
  let running = 0
  let most = 0
  const started: number[] = []
  await runPool([1, 2, 3, 4, 5, 6, 7], 3, async (item) => {
    started.push(item)
    running++
    most = Math.max(most, running)
    await new Promise((resolve) => setTimeout(resolve, 5 + (item % 3) * 3))
    running--
  })
  assert.deepEqual(started, [1, 2, 3, 4, 5, 6, 7])
  assert.equal(most, 3)
})

test('an empty pool is done at once', async () => {
  let calls = 0
  await runPool([], 4, async () => void calls++)
  assert.equal(calls, 0)
})

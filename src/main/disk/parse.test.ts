import assert from 'node:assert/strict'
import { test } from 'node:test'
import { anyInside, isInside, mapLimit, parseDuBytes, parseLsofCwds } from './parse'

test('lsof field output gives every process’s working folder once', () => {
  const output = ['p101', 'fcwd', 'n/Users/you/.scop/worktrees/scop/a', 'p102', 'fcwd', 'n/', 'p103', 'fcwd', 'n/Users/you/.scop/worktrees/scop/a', 'lsof: WARNING: something'].join('\n')
  assert.deepEqual(parseLsofCwds(output), ['/Users/you/.scop/worktrees/scop/a', '/'])
})

test('inside means the folder itself or below it, never a sibling with the same prefix', () => {
  assert.ok(isInside('/w/scop/a', '/w/scop/a'))
  assert.ok(isInside('/w/scop/a/src/x', '/w/scop/a'))
  assert.equal(isInside('/w/scop/ab', '/w/scop/a'), false)
  assert.equal(isInside('/w/scop', '/w/scop/a'), false)
  assert.ok(anyInside(['/', '/w/scop/a/node_modules/.bin'], '/w/scop/a'))
  assert.equal(anyInside(['/'], '/w/scop/a'), false)
})

test('du -sk output becomes bytes', () => {
  assert.equal(parseDuBytes('2048\t/Users/you/x\n'), 2048 * 1024)
  assert.equal(parseDuBytes(''), 0)
})

test('mapLimit keeps order and caps how many run at once', async () => {
  let running = 0
  let most = 0
  const out = await mapLimit([5, 1, 4, 2, 3], 2, async (n) => {
    running++
    most = Math.max(most, running)
    await new Promise((done) => setTimeout(done, n))
    running--
    return n * 10
  })
  assert.deepEqual(out, [50, 10, 40, 20, 30])
  assert.equal(most, 2)
})

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { changedShare, looksStill, waitForStill } from './still'

/** A width×height bitmap of one grey, 4 bytes a pixel. */
const flat = (width: number, height: number, grey: number) => new Uint8Array(width * height * 4).fill(grey)

test('a blinking caret or JPEG noise is still; a moved sheet is not', () => {
  const before = flat(160, 100, 200)
  const noisy = before.map((value) => value + 10)
  assert.equal(changedShare(before, noisy), 0)
  const caret = before.slice()
  for (let y = 40; y < 50; y++) caret.fill(0, (y * 160 + 30) * 4, (y * 160 + 31) * 4)
  assert.ok(looksStill(before, caret), 'a 1×10 caret is under the threshold')
  const sheet = before.slice()
  sheet.fill(40, 0, 160 * 30 * 4)
  assert.ok(!looksStill(before, sheet))
  assert.equal(changedShare(before, flat(80, 100, 200)), 1, 'a different size is a different frame')
})

test('waits while the screen moves and stops at the first still pair', async () => {
  const frames = [10, 60, 120, 120, 120].map((grey) => flat(8, 8, grey))
  let taken = 0
  const frame = await waitForStill(
    async () => frames[taken++],
    (bitmap) => bitmap,
  )
  assert.equal(taken, 4, 'stopped once two frames in a row matched')
  assert.equal(frame[0], 120)
})

test('a still screen costs two captures; one that never settles stops at the limit', async () => {
  let taken = 0
  await waitForStill(
    async () => (taken++, flat(4, 4, 90)),
    (bitmap) => bitmap,
  )
  assert.equal(taken, 2)

  let clock = 0
  taken = 0
  const frame = await waitForStill(
    async () => ((clock += 200), flat(4, 4, taken++ * 50)),
    (bitmap) => bitmap,
    { maxMs: 1000, now: () => clock },
  )
  assert.ok(taken <= 7, `took ${taken} frames`)
  assert.equal(frame[0], ((taken - 1) * 50) & 255)
})

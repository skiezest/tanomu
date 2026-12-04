import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fitPath, LIVE_SCALE, snap, strokeFor, subpaths } from './iconFit'

const numbers = (d: string) => (d.match(/-?\d+\.?\d*/g) ?? []).map(Number)
const whole = (n: number) => Math.abs(n - Math.round(n)) < 1e-9

test('the stroke is about 9% of the size, in quarter pixels', () => {
  assert.equal(strokeFor(12), 1.25)
  assert.equal(strokeFor(14), 1.25)
  assert.equal(strokeFor(16), 1.5)
  assert.equal(strokeFor(20), 1.75)
  assert.equal(strokeFor(28), 2)
  for (const size of [10, 11, 12, 13, 14, 15, 16, 18, 20, 24, 28]) assert.ok(whole(strokeFor(size) * 4))
})

test("the stroke's outer edge lands on a device pixel boundary", () => {
  for (const size of [12, 13, 14, 16, 20]) {
    const stroke = strokeFor(size)
    for (const u of [2.5, 3.5, 5, 8, 9.5, 14.5, 16, 19, 20.5, 21.5]) {
      const p = snap((u * size) / 24, size, stroke, 2)
      const outer = p < size / 2 ? p - stroke / 2 : p + stroke / 2
      assert.ok(whole(outer * 2), `${size}px, ${u}: ${outer}`)
    }
  }
})

test('points move by half a device pixel at most', () => {
  for (const size of [12, 14, 16, 20]) {
    for (let u = 2; u <= 22; u += 0.25) {
      const px = (u * size) / 24
      assert.ok(Math.abs(snap(px, size, strokeFor(size), 2) - px) <= 0.25 + 1e-9)
    }
  }
})

test('mirrored points stay mirrored', () => {
  for (const size of [11, 12, 13, 14, 16, 20]) {
    const stroke = strokeFor(size)
    const mid = Math.round(size) / 2
    for (const u of [3, 3.5, 5, 6.5, 8, 9.5, 11]) {
      const a = snap((u * size) / 24, size, stroke, 2)
      const b = snap(((24 - u) * size) / 24, size, stroke, 2)
      assert.ok(Math.abs(a + b - 2 * mid) < 1e-9, `${size}px, ${u}`)
    }
  }
})

test('glyphs are enlarged about the middle', () => {
  const [x0, , x1] = numbers(fitPath('M3.5 12h17', 24, 2, 2))
  assert.ok(Math.abs((x0 + x1) / 2 - 12) < 1e-9)
  assert.ok(Math.abs((x1 - x0) / 17 - LIVE_SCALE) < 0.05)
})

test('relative and absolute commands end at the same place', () => {
  const rel = fitPath('M4 4h6v6a3 3 0 0 1-3 3z', 14, 1.25, 2)
  const abs = fitPath('M4 4H10V10A3 3 0 0 1 7 13Z', 14, 1.25, 2)
  assert.equal(rel, abs)
})

test('a dot keeps a hair of length so its round cap is drawn', () => {
  assert.match(fitPath('M12 16h.01', 14, 1.25, 2), /^M[\d.]+ [\d.]+h\.01$/)
})

test('arc radii follow the snapped chord', () => {
  const d = fitPath('M3.5 12a8.5 8.5 0 0 1 17 0', 14, 1.25, 2)
  const [x0, , rx, , , , , x1] = numbers(d)
  assert.ok(Math.abs((x1 - x0) / 2 - rx) < 0.002)
})

test('a fitted path splits into one part per stroke, in drawing order', () => {
  const parts = subpaths(fitPath('M6 5v14M12 5v8M18 5v11', 13, 1, 2))
  assert.equal(parts.length, 3)
  for (const part of parts) assert.match(part, /^M[\d.]+ [\d.]+L[\d.]+ [\d.]+$/)
  assert.equal(parts.join(''), fitPath('M6 5v14M12 5v8M18 5v11', 13, 1, 2))
})

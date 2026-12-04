import assert from 'node:assert/strict'
import { test } from 'node:test'
import { FrameThrottle, nextDelay } from './throttle'

/** A fake clock: timers run when time is advanced past them. */
function fakeClock() {
  let now = 0
  let timers: { at: number; fn: () => void; id: number }[] = []
  let ids = 0
  return {
    now: () => now,
    setTimeout: (fn: () => void, ms: number) => {
      const id = ++ids
      timers.push({ at: now + ms, fn, id })
      return id
    },
    clearTimeout: (id: unknown) => {
      timers = timers.filter((timer) => timer.id !== id)
    },
    advance(ms: number) {
      now += ms
      const due = timers.filter((timer) => timer.at <= now)
      timers = timers.filter((timer) => timer.at > now)
      due.forEach((timer) => timer.fn())
    },
  }
}

test('sends the first frame at once, then at most one per interval, always the latest', () => {
  const clock = fakeClock()
  const sent: number[] = []
  const throttle = new FrameThrottle<number>(50, (frame) => sent.push(frame), clock)
  throttle.push(1)
  assert.deepEqual(sent, [1])
  clock.advance(10)
  throttle.push(2)
  clock.advance(10)
  throttle.push(3)
  assert.deepEqual(sent, [1], 'frames inside the interval wait')
  clock.advance(30)
  assert.deepEqual(sent, [1, 3], 'the latest one goes out when the interval ends; 2 is dropped')
  clock.advance(100)
  throttle.push(4)
  assert.deepEqual(sent, [1, 3, 4], 'after a quiet spell frames go out at once again')
})

test('cancel drops the waiting frame', () => {
  const clock = fakeClock()
  const sent: number[] = []
  const throttle = new FrameThrottle<number>(50, (frame) => sent.push(frame), clock)
  throttle.push(1)
  throttle.push(2)
  throttle.cancel()
  clock.advance(100)
  assert.deepEqual(sent, [1])
})

test('polling waits only for what is left of the interval', () => {
  assert.equal(nextDelay(1000, 1100, 300), 200)
  assert.equal(nextDelay(1000, 1400, 300), 0)
})

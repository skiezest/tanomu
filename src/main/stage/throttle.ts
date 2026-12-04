/**
 * Paces a stream of frames to at most one per `intervalMs`, always delivering
 * the latest: frames that arrive during the wait replace each other, and the
 * last one goes out when the interval ends. Clock and timers are injected for tests.
 */
export class FrameThrottle<Frame> {
  private last = Number.NEGATIVE_INFINITY
  private pending: Frame | undefined
  private timer: unknown

  constructor(
    private readonly intervalMs: number,
    private readonly deliver: (frame: Frame) => void,
    private readonly clock: { now(): number; setTimeout(fn: () => void, ms: number): unknown; clearTimeout(handle: unknown): void } = {
      now: () => Date.now(),
      setTimeout: (fn, ms) => setTimeout(fn, ms),
      clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    },
  ) {}

  push(frame: Frame): void {
    const wait = this.last + this.intervalMs - this.clock.now()
    if (wait <= 0 && this.timer === undefined) {
      this.send(frame)
      return
    }
    this.pending = frame
    this.timer ??= this.clock.setTimeout(() => {
      this.timer = undefined
      const next = this.pending
      this.pending = undefined
      if (next !== undefined) this.send(next)
    }, Math.max(0, wait))
  }

  /** Drops any frame still waiting. */
  cancel(): void {
    if (this.timer !== undefined) this.clock.clearTimeout(this.timer)
    this.timer = undefined
    this.pending = undefined
  }

  private send(frame: Frame): void {
    this.last = this.clock.now()
    this.deliver(frame)
  }
}

/** How long a polling loop waits before its next tick so ticks start at most every `intervalMs`. */
export function nextDelay(tickStartedAt: number, now: number, intervalMs: number): number {
  return Math.max(0, tickStartedAt + intervalMs - now)
}

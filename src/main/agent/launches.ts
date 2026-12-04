import type { ID } from '@shared/types'

/** Thrown inside a launch that Stop called off, to unwind it. */
export class LaunchCancelled extends Error {
  constructor() {
    super('The launch was stopped.')
  }
}

export interface Launch {
  readonly cancelled: boolean
  /** Undoes something the launch set up (a relay token, a config file), should it be called off before its run starts. */
  onCancel(undo: () => void): void
  /** Awaits a step of the launch, then unwinds it (LaunchCancelled) if Stop came meanwhile. */
  step<T>(promise: Promise<T> | T): Promise<T>
}

/**
 * Launches between "Start" and a live CLI process. Starting a run reads notes, resolves the CLI, may wait for a
 * sign-in and reads the repo's setup: seconds in which the task already shows as running but has no process to
 * kill. Stop in that window calls the launch off here, so the CLI never starts.
 */
export class Launches {
  private readonly pending = new Map<ID, LaunchRecord>()

  /** A new launch for the task; one already under way for it is called off. */
  begin(taskId: ID): Launch {
    this.cancel(taskId)
    const record = new LaunchRecord()
    this.pending.set(taskId, record)
    return record
  }

  /** The launch reached its process (or failed): it no longer needs calling off. */
  end(taskId: ID, launch: Launch): void {
    if (this.pending.get(taskId) === launch) this.pending.delete(taskId)
  }

  /** Calls off the task's launch, undoing what it set up. True when there was one. */
  cancel(taskId: ID): boolean {
    const record = this.pending.get(taskId)
    if (!record) return false
    this.pending.delete(taskId)
    record.cancel()
    return true
  }

  cancelAll(): void {
    for (const taskId of [...this.pending.keys()]) this.cancel(taskId)
  }

  get size(): number {
    return this.pending.size
  }

  /** The tasks with a launch under way. */
  get taskIds(): ID[] {
    return [...this.pending.keys()]
  }
}

class LaunchRecord implements Launch {
  cancelled = false
  private undo: (() => void)[] = []

  onCancel(undo: () => void): void {
    if (this.cancelled) undo()
    else this.undo.push(undo)
  }

  async step<T>(promise: Promise<T> | T): Promise<T> {
    const value = await promise
    if (this.cancelled) throw new LaunchCancelled()
    return value
  }

  cancel(): void {
    this.cancelled = true
    for (const undo of this.undo.splice(0).reverse()) {
      try {
        undo()
      } catch {
        // Undoing is best effort: the launch is over either way.
      }
    }
  }
}

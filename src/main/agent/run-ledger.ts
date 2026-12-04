import type { InterruptedRun } from '@shared/bridge'
import type { ID } from '@shared/types'

/** Where the ledger lives; JsonFile in the app, an in-memory fake in tests. */
export interface LedgerStore {
  read(): Promise<InterruptedRun[] | null>
  write(runs: InterruptedRun[]): Promise<void>
}

/**
 * Agent runs that are going right now, kept on disk. A run leaves the ledger when it ends on its own or the user
 * stops it, but not when Scop quits, crashes or is force quit: whatever is still in the file at the next launch was
 * cut off, and Scop picks those tasks back up.
 */
export class RunLedger {
  private readonly live = new Map<ID, InterruptedRun>()
  /** Left by the previous launch and not yet handed out; kept in the file until then, in case Scop quits again first. */
  private untaken: InterruptedRun[] = []
  private readonly loaded: Promise<void>
  private quitting = false

  constructor(private readonly store: LedgerStore) {
    this.loaded = store.read().then(
      (runs) => {
        this.untaken = Array.isArray(runs) ? runs.filter((run) => run && typeof run.taskId === 'string' && typeof run.runId === 'string') : []
      },
      () => undefined,
    )
  }

  begin(run: InterruptedRun): void {
    this.live.set(run.taskId, run)
    this.save()
  }

  /** The CLI reported its session id: a resume can continue that conversation. */
  session(taskId: ID, runId: string, sessionId: string): void {
    const run = this.live.get(taskId)
    if (!run || run.runId !== runId || run.sessionId === sessionId) return
    this.live.set(taskId, { ...run, sessionId })
    this.save()
  }

  /** The run is over. Ignored while quitting, so runs stopped by the quit stay to be resumed. */
  end(taskId: ID, runId: string): void {
    if (this.quitting || this.live.get(taskId)?.runId !== runId) return
    this.live.delete(taskId)
    this.save()
  }

  /** Scop is quitting: the runs it stops now were interrupted, not finished. */
  quit(): Promise<void> {
    this.quitting = true
    return this.store.write(this.snapshot()).catch(() => undefined)
  }

  /**
   * The runs the previous launch left unfinished, handed out once (a reloaded window must not resume them twice).
   * Tasks that already started a new run since are left out.
   */
  async takeInterrupted(): Promise<InterruptedRun[]> {
    await this.loaded
    const taken = this.untaken.filter((run) => !this.live.has(run.taskId))
    this.untaken = []
    this.save()
    return taken
  }

  private snapshot(): InterruptedRun[] {
    return [...this.untaken.filter((run) => !this.live.has(run.taskId)), ...this.live.values()]
  }

  private save(): void {
    void this.loaded.then(() => this.store.write(this.snapshot())).catch(() => undefined)
  }
}

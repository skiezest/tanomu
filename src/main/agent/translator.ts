import type { AgentEvent } from '@shared/bridge'

/** Turns one agent CLI's JSONL output into Scop AgentEvents, line by line. */
export interface AgentTranslator {
  /** Whether the run reported its final result (success or failure). */
  readonly finished: boolean
  /** Between turns with no background work left: a run that keeps its input open can be closed now. */
  readonly idle?: boolean
  push(line: string): AgentEvent[]
}

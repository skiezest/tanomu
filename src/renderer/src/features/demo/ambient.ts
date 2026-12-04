import type { AgentEvent } from '@shared/bridge'
import type { AgentRef, Task, ThreadEntry } from '@shared/types'
import { awaitDemoPermission } from '@/bridge/demoAgent'
import { DEMO_RUN_ID, type DemoWorkspace, type LiveScript } from './workspace'

/** How often a demo agent takes its next step, in ms (jittered between the two). */
const STEP_MIN = 5_000
const STEP_MAX = 9_000
/** How long a step's tool shows as running before it ends. */
const TOOL_MS = 1_800
/** Passes through a script that add thread entries; later passes only change the activity line. */
const PASSES_WITH_ENTRIES = 2

interface Host {
  apply(event: AgentEvent): void
  task(taskId: string): Task | undefined
}

/**
 * Keeps the demo board looking alive without running anything: each task seeded
 * as running walks through its scripted steps (tool rows, the card's activity
 * line, subagent rows) on a loop, and the seeded permission request plays out
 * when you answer it. A task stops following its script as soon as something
 * else drives it (you stop it, send it a message, or move it), since that gives
 * it a new run id or ends its run. Returns a function that stops everything.
 */
export function startDemoLife(demo: DemoWorkspace, host: Host): () => void {
  const timers = new Set<number>()
  const later = (ms: number, run: () => void) => {
    const timer = window.setTimeout(() => {
      timers.delete(timer)
      run()
    }, ms)
    timers.add(timer)
  }

  for (const [taskId, script] of Object.entries(demo.live)) follow(taskId, script, host, later)
  for (const { taskId, requestId } of demo.permissions) awaitDemoPermission(requestId, (allowed) => playTestFlight(taskId, allowed, host, later))

  return () => {
    timers.forEach((timer) => window.clearTimeout(timer))
    timers.clear()
  }
}

type Later = (ms: number, run: () => void) => void

function follow(taskId: string, script: LiveScript, host: Host, later: Later) {
  const lead: AgentRef = { id: `${taskId}-lead`, name: 'Tanomu' }
  const who = (agent: string) => (agent === 'lead' ? lead : (script.subagents.find((s) => s.id === agent) ?? lead))
  const scripted = () => {
    const task = host.task(taskId)
    return task?.agent.state === 'running' && task.agent.runId === DEMO_RUN_ID
  }
  const emit = (event: DistributiveOmit<AgentEvent, 'taskId' | 'runId'>) => host.apply({ ...event, taskId, runId: DEMO_RUN_ID } as AgentEvent)

  let step = 0
  let counter = 0
  const tick = () => {
    if (!scripted() || !script.steps.length) return
    // The run was seeded mid-tool; that tool ends with the first step.
    if (step === 0) for (const entry of host.task(taskId)!.thread) if (entry.kind === 'tool' && entry.state === 'running') emit({ type: 'entry-update', entryId: entry.id, patch: { state: 'done' } })

    const { agent, tool, summary } = script.steps[step % script.steps.length]
    emit({ type: 'agent', patch: { activity: summary } })
    if (step < script.steps.length * PASSES_WITH_ENTRIES) {
      const id = `${taskId}-live-${++counter}`
      const entry: ThreadEntry = { kind: 'tool', id, createdAt: new Date().toISOString(), agent: who(agent), tool, summary, state: 'running' }
      emit({ type: 'entry', entry })
      later(TOOL_MS, () => scripted() && emit({ type: 'entry-update', entryId: id, patch: { state: 'done' } }))
    }
    step++
    later(STEP_MIN + Math.random() * (STEP_MAX - STEP_MIN), tick)
  }
  // Stagger the cards so they don't all change at once.
  later(800 + Math.random() * 3_000, tick)
}

/** The seeded TestFlight upload, once you allow or deny it on the card. */
function playTestFlight(taskId: string, allowed: boolean, host: Host, later: Later) {
  const runId = `demo-permission-${Date.now()}`
  const emit = (event: DistributiveOmit<AgentEvent, 'taskId' | 'runId'>) => host.apply({ ...event, taskId, runId } as AgentEvent)
  const lead: AgentRef = { id: `${taskId}-lead`, name: 'Tanomu' }
  const at = () => new Date().toISOString()
  const say = (text: string) => emit({ type: 'entry', entry: { kind: 'message', id: `${runId}-${Math.random().toString(36).slice(2)}`, createdAt: at(), author: 'agent', agent: lead, text } })

  emit({ type: 'agent', patch: { state: 'running', runId, permission: undefined, activity: allowed ? 'Uploading build 418' : 'Wrapping up', finishedAt: undefined } })
  emit({ type: 'status', category: 'active' })
  if (!allowed) {
    later(1_200, () => say('Okay, I won’t upload it. Build 418 is archived locally if you want to send it later.'))
    later(1_600, () => {
      emit({ type: 'agent', patch: { state: 'done', activity: undefined, finishedAt: at() } })
      emit({ type: 'status', category: 'review' })
    })
    return
  }
  const upload = `${runId}-upload`
  later(600, () => emit({ type: 'entry', entry: { kind: 'tool', id: upload, createdAt: at(), agent: lead, tool: 'Bash', summary: 'bundle exec fastlane beta --build_number 418', state: 'running' } }))
  later(3_400, () => emit({ type: 'agent', patch: { activity: 'Waiting for App Store Connect to process the build' } }))
  later(6_000, () => emit({ type: 'entry-update', entryId: upload, patch: { state: 'done' } }))
  later(6_400, () => say('Uploaded. Build 3.2 (418) is processing on App Store Connect; internal testers get it in about ten minutes. I listed the 3.2 changes as the “What to test” notes.'))
  later(6_800, () => {
    emit({ type: 'agent', patch: { state: 'done', activity: undefined, finishedAt: at(), costUsd: 0.38 } })
    emit({ type: 'status', category: 'review' })
  })
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never

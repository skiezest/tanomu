import { ACCENTS } from '@shared/types'
import { bridge } from '@/bridge'
import { isUntouchedSample } from './defaults'
import { migrateBoards, scopSkipsReview } from './migrate'
import { selectWorkspace, useScop } from './store'
import { isDemo } from '@/features/demo/mode'
import { startDemoLife } from '@/features/demo/ambient'
import { demoWorkspace } from '@/features/demo/workspace'
import { routeAgentEvent } from '@/features/board/agentActions'

const SAVE_DELAY = 300

/**
 * Loads the saved workspace, then keeps it saved and keeps agent events flowing
 * into the store. Called once before the first render.
 */
export async function startPersistence() {
  const saved = await bridge.workspace.load().catch(() => null)
  if (isDemo) {
    // The demo's seeded permission request is scripted (features/demo), so it survives a reload.
    if (saved?.projects.length) useScop.getState().replaceWorkspace(saved)
  }
  // Earlier builds opened on a sample project; if it was never touched, start clean instead.
  else if (saved?.projects.length && !isUntouchedSample(saved)) useScop.getState().replaceWorkspace(dropStalePermissions(scopSkipsReview(migrateBoards(dropRetiredColors(saved)))))

  let timer: number | undefined
  let last = selectWorkspace(useScop.getState())
  useScop.subscribe((state) => {
    const next = selectWorkspace(state)
    // UI-only changes keep the same workspace references; skip those.
    if (Object.keys(next).every((key) => next[key as keyof typeof next] === last[key as keyof typeof last])) return
    last = next
    window.clearTimeout(timer)
    timer = window.setTimeout(() => bridge.workspace.save(last), SAVE_DELAY)
  })

  // Through the board's agent actions, which finish tasks of projects that skip review instead of stopping them there.
  bridge.agent.onEvent(routeAgentEvent)

  if (isDemo) startDemoLife(demoWorkspace(), { apply: (event) => useScop.getState().applyAgentEvent(event), task: (id) => useScop.getState().tasks.find((t) => t.id === id) })

  // Handy for debugging and for driving the UI in screenshots.
  ;(window as unknown as { __scop: typeof useScop }).__scop = useScop
}

/** Cool hues (blue, violet, teal) were retired for a monochrome palette; saved ones become mono. */
/** A permission request belongs to a run, and no run survives a restart. */
function dropStalePermissions<W extends { tasks: { agent: { permission?: unknown } }[] }>(workspace: W): W {
  return { ...workspace, tasks: workspace.tasks.map((task) => (task.agent.permission ? { ...task, agent: { ...task.agent, permission: undefined } } : task)) }
}

function dropRetiredColors<T>(value: T): T {
  if (Array.isArray(value)) return value.map(dropRetiredColors) as T
  if (!value || typeof value !== 'object') return value
  const out: Record<string, unknown> = {}
  for (const [key, v] of Object.entries(value)) {
    out[key] = key === 'color' && typeof v === 'string' && !(ACCENTS as readonly string[]).includes(v) ? 'mono' : dropRetiredColors(v)
  }
  return out as T
}

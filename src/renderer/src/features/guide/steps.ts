import { useEffect } from 'react'
import { create } from 'zustand'
import type { AgentCheck } from '@shared/bridge'
import { setupDone, setupSteps, type SetupContext, type SetupStep } from '@shared/setup'
import type { AgentProvider } from '@shared/types'
import { bridge } from '@/bridge'
import { isFirstProjectUnnamed, isSampleProject } from '@/state/defaults'
import { useScop, type ScopState } from '@/state/store'

const checks = new Map<AgentProvider, Promise<AgentCheck>>()
/** The latest answer per provider, for code outside React (the Delegate's turns). */
const useChecked = create<Partial<Record<AgentProvider, AgentCheck>>>(() => ({}))

/** The agent CLI's status (the chosen provider unless one is named), asked once per session and provider (again on `recheck`). */
export function useAgentCheck(only?: AgentProvider) {
  const chosen = useScop((s) => s.settings.provider ?? 'claude')
  const provider = only ?? chosen
  // Shared, so a sign-in finished in one place ticks the step everywhere at once.
  const result = useChecked((all) => all[provider])
  const keep = (next: AgentCheck | undefined) => useChecked.setState({ [provider]: next })
  const load = (fresh: boolean) => {
    let check = checks.get(provider)
    if (fresh || !check) {
      check = bridge.agent.check(provider).catch((error: Error) => ({ ready: false, problem: error.message }))
      checks.set(provider, check)
    }
    if (fresh) keep(undefined)
    void check.then((next) => checks.get(provider) === check && keep(next))
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!checks.has(provider)) load(false)
  }, [provider])
  /** Takes a fresh result from an install or sign-in. */
  const settle = (next: AgentCheck) => {
    checks.set(provider, Promise.resolve(next))
    keep(next)
  }
  return { provider, result, recheck: () => load(true), settle }
}

/** The setup checklist, read from the workspace: nothing is ticked by hand. */
export function stepsOf(state: Pick<ScopState, 'projects' | 'tasks' | 'settings'>, claudeReady: boolean): SetupStep[] {
  // The sample project is for looking around; it doesn't count as your own setup.
  const projects = state.projects.filter((p) => !isSampleProject(p))
  const own = new Set(projects.map((p) => p.id))
  const tasks = state.tasks.filter((t) => own.has(t.projectId))
  const delegated = tasks.filter((t) => t.thread.length > 0 || t.agent.state !== 'idle')
  const category = (task: (typeof tasks)[number]) => projects.find((p) => p.id === task.projectId)?.statuses.find((s) => s.id === task.statusId)?.category
  return setupSteps({
    claudeReady,
    hasProject: projects.some((p) => !!p.repoPath || !isFirstProjectUnnamed(p)),
    hasMap: projects.some((p) => p.maps.length > 0),
    hasDelegatedTask: delegated.length > 0,
    hasApprovedTask: delegated.some((t) => category(t) === 'done'),
  })
}

/** Each step of setup and whether the workspace shows it done. */
export function useGuideSteps(): SetupStep[] {
  const projects = useScop((s) => s.projects)
  const tasks = useScop((s) => s.tasks)
  const settings = useScop((s) => s.settings)
  const { result } = useAgentCheck()
  return stepsOf({ projects, tasks, settings }, !!result?.ready)
}

/** Setup as the Delegate should see it on its next turn; undefined once it is done or the guide is hidden. */
export function setupContext(state: ScopState = useScop.getState()): SetupContext | undefined {
  if (state.settings.guide?.dismissed) return undefined
  const ready = !!useChecked.getState()[state.settings.provider ?? 'claude']?.ready
  const steps = stepsOf(state, ready)
  return setupDone(steps) ? undefined : { steps }
}

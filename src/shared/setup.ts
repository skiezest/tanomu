/**
 * Getting started: a new user sets Scop up in a conversation with the Delegate, and a short
 * checklist beside it ticks itself from what actually happened in the workspace.
 */
export const SETUP_STEPS = ['claude', 'project', 'context', 'task', 'review'] as const

export type SetupStepId = (typeof SETUP_STEPS)[number]

export interface SetupStep {
  id: SetupStepId
  done: boolean
}

/** Something that happened without a message from the user, which the Delegate should pick up from. */
export type SetupEvent = 'project-opened'

/** Travels with a Delegate turn while setup is under way, so the Delegate knows where the user is. */
export interface SetupContext {
  steps: SetupStep[]
  event?: SetupEvent
}

/** The step the user is on: the first one still open. Undefined once everything is done. */
export const currentStep = (steps: SetupStep[]): SetupStepId | undefined => steps.find((step) => !step.done)?.id

export const setupDone = (steps: SetupStep[]): boolean => steps.every((step) => step.done)

export const stepTitles: Record<SetupStepId, string> = {
  claude: 'Connect Claude',
  project: 'Open your project',
  context: 'Give agents context',
  task: 'Hand off a first task',
  review: 'Review and approve',
}

/** What the workspace shows about setup, as plain facts. */
export interface SetupFacts {
  claudeReady: boolean
  /** A project has a folder or a name of its own. */
  hasProject: boolean
  hasMap: boolean
  /** A task has been handed to an agent. */
  hasDelegatedTask: boolean
  /** A task an agent worked on was approved. */
  hasApprovedTask: boolean
}

/**
 * The checklist from the facts. Later steps imply the earlier ones: someone with an approved
 * task has plainly connected Claude, even when this session's check hasn't come back yet.
 */
export function setupSteps(facts: SetupFacts): SetupStep[] {
  const done: Record<SetupStepId, boolean> = {
    claude: facts.claudeReady || facts.hasDelegatedTask || facts.hasApprovedTask,
    project: facts.hasProject,
    context: facts.hasMap,
    task: facts.hasDelegatedTask || facts.hasApprovedTask,
    review: facts.hasApprovedTask,
  }
  return SETUP_STEPS.map((id) => ({ id, done: done[id] }))
}

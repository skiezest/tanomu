/** ⌘1–9: the commands that switch to a project by its place in the project list share this id prefix. */
export const PROJECT_SWITCH = 'project.switch.'

/** How many places in the list have a command (and so a key). */
export const PROJECT_SWITCH_PLACES = 9

/** The command that switches to the project at this place in the list (0-based). */
export const projectSwitchId = (place: number) => `${PROJECT_SWITCH}${place + 1}`

/** The place in the list (0-based) a "switch to project N" command picks; undefined for any other command. */
export function projectPlace(commandId: string): number | undefined {
  if (!commandId.startsWith(PROJECT_SWITCH)) return undefined
  const place = Number(commandId.slice(PROJECT_SWITCH.length)) - 1
  return Number.isInteger(place) && place >= 0 && place < PROJECT_SWITCH_PLACES ? place : undefined
}

/** The project a command switches to, when it is one of the nine and that place has a project. */
export function projectForCommand<P>(commandId: string, projects: readonly P[]): P | undefined {
  const place = projectPlace(commandId)
  return place === undefined ? undefined : projects[place]
}

/** What a project's agents are up to, as the project dropdown's row says it: "2 need you, 1 working". */
export function projectStatus({ waiting, working }: { waiting: number; working: number }): string {
  return [waiting && `${waiting} need${waiting === 1 ? 's' : ''} you`, working && `${working} working`].filter(Boolean).join(', ')
}

/** How many of each project's tasks wait on you and how many have an agent working, by project id. */
export function projectCounts<P extends { id: string }, T extends { projectId: string }>(
  projects: readonly P[],
  tasks: readonly T[],
  state: (task: T, project: P) => 'waiting' | 'working' | undefined,
): Map<string, { waiting: number; working: number }> {
  const byProject = new Map<string, { waiting: number; working: number }>()
  const byId = new Map(projects.map((p) => [p.id, p]))
  for (const project of projects) byProject.set(project.id, { waiting: 0, working: 0 })
  for (const task of tasks) {
    const project = byId.get(task.projectId)
    const count = byProject.get(task.projectId)
    const now = project && state(task, project)
    if (count && now) count[now] += 1
  }
  return byProject
}

import type { ID, Project } from '@shared/types'
import { bridge } from '@/bridge'
import { isPanel, owned } from '@/state/owner'
import { useScop } from '@/state/store'

const show = owned('delegate.openTask', (projectId: ID, taskId: ID) => {
  const state = useScop.getState()
  if (state.activeProjectId !== projectId) state.setProject(projectId)
  state.navigate({ kind: 'task', taskId })
})

/** Opens a task from the Delegate, switching to its project first. From the menu bar panel, the main window comes forward with it. */
export function openTask(project: Project, taskId: ID) {
  show(project.id, taskId)
  if (isPanel) void bridge.panel.openMain()
}

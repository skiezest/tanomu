import type { ID } from '@shared/types'
import { placeExists, type Workspace } from './history'
import type { View } from './store'
import { homeView } from './home'

/** Where each project was last pointed, so switching back lands where you left it. Kept for the session. */
export type ProjectViews = Record<ID, View>

/** Leaving a project remembers the view it was showing. */
export function rememberView(views: ProjectViews, projectId: ID, view: View): ProjectViews {
  return { ...views, [projectId]: view }
}

/** The view a project opens on: where you left it, or its home (state/home) when that is new or has since been deleted. */
export function viewOnEntering(views: ProjectViews, projectId: ID, workspace: Workspace): View {
  const view = views[projectId]
  return view && placeExists(workspace, { projectId, view }) ? view : homeView()
}

/** Moves one id to another's place: the order after dropping `id` on `over`. */
export function moveTo<T>(order: T[], id: T, over: T): T[] {
  const from = order.indexOf(id)
  const to = order.indexOf(over)
  if (from < 0 || to < 0 || from === to) return order
  const next = [...order]
  next.splice(to, 0, ...next.splice(from, 1))
  return next
}

/** Moves one id a step up (-1) or down (+1); at either end the order stays as it is. */
export function moveBy<T>(order: T[], id: T, step: -1 | 1): T[] {
  const from = order.indexOf(id)
  const to = from + step
  if (from < 0 || to < 0 || to >= order.length) return order
  return moveTo(order, id, order[to])
}

/** One or two letters for a project's tile: the initials of its first two words (both capitals), or the start of a single word. */
export function projectInitials(name: string): string {
  const words = name.trim().split(/[\s\-_./]+/).filter(Boolean)
  if (words.length === 0) return '?'
  if (words.length > 1) return ([...words[0]][0] + [...words[1]][0]).toUpperCase()
  const [first, second = ''] = [...words[0]]
  return first.toUpperCase() + second
}

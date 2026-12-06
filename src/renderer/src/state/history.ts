import type { ID } from '@shared/types'
import type { View } from './store'

/** One stop in the back/forward history: a view, in the project it was seen in. */
export interface Place {
  projectId: ID
  view: View
}

export interface History {
  back: Place[]
  forward: Place[]
  /** Where you were when you last left this page; unset while you are on it. */
  left?: Place
}

/**
 * The pages that each keep their own back/forward history: the board with its tasks and their
 * reviews, the mind maps and their notes, Agents, Settings and the guide, in each project.
 */
export type Page = 'board' | 'maps' | 'agents' | 'settings' | 'guide'

/** Every page's history, by pageKey. Switching project or page never adds a step to any of them. */
export type Histories = Record<string, History>

const LIMIT = 100

/** What a place can point at: enough of the workspace to tell whether it is still there. */
export interface Workspace {
  projects: { id: ID; maps: { id: ID }[]; evals?: { id: ID }[] }[]
  tasks: { id: ID }[]
}

export const emptyHistory: History = { back: [], forward: [] }

/** The page a view belongs to. */
export function pageOf(view: View): Page {
  switch (view.kind) {
    case 'board':
    case 'task':
    case 'review':
      return 'board'
    default:
      return view.kind
  }
}

/** Which history a place's moves go into: its page, in its project. */
export const pageKey = ({ projectId, view }: Place): string => `${projectId}/${pageOf(view)}`

export const samePage = (a: Place, b: Place): boolean => pageKey(a) === pageKey(b)

/** The history of the page a place is on. */
export const historyAt = (histories: Histories, place: Place): History => histories[pageKey(place)] ?? emptyHistory

/**
 * Going from one place to another. Within a page it is a step back can undo. Going to another
 * page or project adds no step: the page you leave keeps its history and remembers where you
 * were, and arriving somewhere else on a page you left records that spot, so Back returns to it.
 */
export function move(histories: Histories, from: Place, to: Place): Histories {
  if (samePage(from, to)) return { ...histories, [pageKey(to)]: visit(historyAt(histories, to), from, to) }
  const { left, ...arrived } = historyAt(histories, to)
  return {
    ...histories,
    [pageKey(from)]: { ...historyAt(histories, from), left: from },
    [pageKey(to)]: left ? visit(arrived, left, to) : arrived,
  }
}

export function samePlace(a: Place, b: Place): boolean {
  if (a.projectId !== b.projectId) return false
  const x = a.view as Record<string, unknown>
  const y = b.view as Record<string, unknown>
  const keys = new Set([...Object.keys(x), ...Object.keys(y)])
  return [...keys].every((key) => x[key] === y[key])
}

/** Moving from one place to another records `from` and drops anything you could go forward to. */
export function visit(history: History, from: Place, to: Place): History {
  if (samePlace(from, to)) return history
  return { back: [...history.back, from].slice(-LIMIT), forward: [] }
}

/** Back or forward within the page you are on, never onto another page or into another project. */
export function stepPage(histories: Histories, current: Place, direction: 'back' | 'forward', exists: (place: Place) => boolean): { histories: Histories; place: Place } | undefined {
  const moved = step(historyAt(histories, current), current, direction, (place) => samePage(place, current) && exists(place))
  return moved && { place: moved.place, histories: { ...histories, [pageKey(current)]: moved.history } }
}

/** Whether stepPage would move. */
export function canStepPage(histories: Histories, current: Place, direction: 'back' | 'forward', exists: (place: Place) => boolean): boolean {
  return canStep(historyAt(histories, current), current, direction, (place) => samePage(place, current) && exists(place))
}

/**
 * Steps back or forward, skipping places that no longer exist (a deleted task,
 * map or project) or that are where you already are.
 */
export function step(history: History, current: Place, direction: 'back' | 'forward', exists: (place: Place) => boolean): { history: History; place: Place } | undefined {
  const source = [...history[direction]]
  const other = direction === 'back' ? 'forward' : 'back'
  while (source.length > 0) {
    const place = source.pop()!
    if (!exists(place) || samePlace(place, current)) continue
    const target = [...history[other], current].slice(-LIMIT)
    return { place, history: direction === 'back' ? { back: source, forward: target } : { back: target, forward: source } }
  }
  return undefined
}

/** A place is gone once its project, task or map has been deleted. */
export function placeExists({ projects, tasks }: Workspace, { projectId, view }: Place): boolean {
  const project = projects.find((p) => p.id === projectId)
  if (!project) return false
  if (view.kind === 'task' || view.kind === 'review') return tasks.some((t) => t.id === view.taskId)
  if (view.kind === 'maps' && view.evalId) return (project.evals ?? []).some((e) => e.id === view.evalId)
  if (view.kind === 'maps' && view.mapId) return project.maps.some((m) => m.id === view.mapId)
  return true
}

/** Whether `step` would move: there is somewhere real to go that isn't where you are. */
export function canStep(history: History, current: Place, direction: 'back' | 'forward', exists: (place: Place) => boolean): boolean {
  return history[direction].some((place) => exists(place) && !samePlace(place, current))
}

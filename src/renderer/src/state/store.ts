import { create } from 'zustand'
import { useShallow } from 'zustand/react/shallow'
import { mergeGuide } from '@shared/diff-guide'
import { withMaterial } from '@shared/review-materials'
import type { AgentEvent } from '@shared/bridge'
import type { SETTINGS_SECTIONS } from '@shared/delegate-tools'
import { agentColumnFor } from '@shared/columns'
import { forgetAccount } from '@shared/accounts'
import { keyOf, unlinkDeleted, type LinkBoard } from '@shared/blockers'
import { prReviewModeOf } from '@shared/pull-requests'
import type { DelegateConversation, DelegateMessage, ID, MapFile, MindMap, Project, Settings, Status, Task, ThreadEntry, Workspace } from '@shared/types'
import { createProject, createTask, emptyWorkspace, sampleProject, seedWorkspace, startingStatus } from './defaults'
import { newId, now } from './ids'
import { mergeReads } from './reads'
import { migrateDelegates, settleExchanges } from './delegates'
import { canStepPage, historyAt, move, placeExists, stepPage, type Histories, type Place } from './history'
import { landOnMaps } from './mapsLanding'
import { homeView, shownView } from './home'
import { loadSidebarLayout } from './sidebarLayout'
import { rememberView, viewOnEntering, type ProjectViews } from './projectViews'
import { isDemo } from '@/features/demo/mode'
import { demoWorkspace } from '@/features/demo/workspace'

/** Where the main island is pointed. The sidebar and command palette navigate by setting this. */
export type View =
  | { kind: 'board' }
  | { kind: 'task'; taskId: ID }
  /** The full-window code review of a task's changes; Esc returns to where it was opened. */
  | { kind: 'review'; taskId: ID; from?: 'board' | 'task'; /** A diff material to show instead of the task's own diff. */ material?: ID }
  /**
   * A map and its open note. `allMaps`: the sidebar lists every map instead of this one's notes (Back returns to them).
   * `evalId`: an eval of the project's maps is open instead (features/evals), with every map in the sidebar.
   */
  | { kind: 'maps'; mapId?: ID; path?: string; allMaps?: boolean; evalId?: ID }
  /** Every agent that is working or waiting on the user, across the project. */
  | { kind: 'agents'; filter?: 'input' | 'working' }
  /** The getting-started guide for a new user. */
  | { kind: 'guide' }
  | { kind: 'settings'; section?: (typeof SETTINGS_SECTIONS)[number] }

interface UiState {
  activeProjectId: ID
  view: View
  /** Tasks selected on the board for keyboard actions. */
  focusedTaskId?: ID
  sidebarOpen: boolean
  paletteOpen: boolean
  createTaskOpen: boolean
  /** Import from Claude Code or Codex (features/import). */
  importOpen: boolean
  /** New project (app/NewProjectDialog), opened from the sidebar, the rail, the palette, File › New Project… or ⌘⇧N. */
  newProjectOpen: boolean
  shortcutsOpen: boolean
  /** The Delegate: a floating window or a docked panel, per settings.delegatePlacement. */
  delegateOpen: boolean
  /** Back/forward history of views, like a browser's, kept for each page of each project (state/history). */
  histories: Histories
  /** The view each project was left on, so the rail switches between them without losing your place. */
  projectViews: ProjectViews
}

interface Actions {
  /** Goes to a view, a step Back can undo. `replace` swaps the current view without a step (a map settling on its entry note). */
  navigate(view: View, options?: { replace?: boolean }): void
  /** ⌘← / ⌘→: steps through the views you visited on the page you are on, never into another page or project. */
  goBack(): void
  goForward(): void
  setUi(patch: Partial<UiState>): void
  /** Switches project and returns to where you left it, adding no back/forward step. Picking the project you are in goes to its home (state/home). */
  setProject(projectId: ID): void
  /** The order of the rail, and of every project list. */
  reorderProjects(orderedIds: ID[]): void

  addProject(name: string, key: string): Project
  updateProject(projectId: ID, patch: Partial<Project>): void
  deleteProject(projectId: ID): void

  addStatus(projectId: ID, status: Omit<Status, 'id'>): void
  updateStatus(projectId: ID, statusId: ID, patch: Partial<Status>): void
  reorderStatuses(projectId: ID, orderedIds: ID[]): void
  deleteStatus(projectId: ID, statusId: ID, moveTasksTo: ID): void

  addTask(projectId: ID, fields?: Partial<Task>): Task
  updateTask(taskId: ID, patch: Partial<Task>): void
  /** Changes status and records it in the thread. */
  setTaskStatus(taskId: ID, statusId: ID, by?: 'user' | 'agent' | 'delegate'): void
  deleteTask(taskId: ID): void
  appendEntry(taskId: ID, entry: ThreadEntry): void
  applyAgentEvent(event: AgentEvent): void

  addMap(projectId: ID, map: Omit<MindMap, 'id' | 'createdAt'>, files?: MapFile[]): MindMap
  updateMap(projectId: ID, mapId: ID, patch: Partial<MindMap>): void
  deleteMap(projectId: ID, mapId: ID): void
  /** In-workspace map files (maps without a rootPath). Disk-backed maps go through the bridge. */
  setMapFiles(mapId: ID, files: MapFile[]): void

  /** Adds a message to the project's conversation with its Delegate. */
  appendDelegateMessage(projectId: ID, message: DelegateMessage): void
  /** Changes a message wherever it is: message ids are unique across projects. */
  updateDelegateMessage(messageId: ID, fn: (message: DelegateMessage) => DelegateMessage): void
  /** Puts the project's current conversation into history and starts an empty one. */
  archiveDelegate(projectId: ID): void
  /** Brings one of the project's earlier conversations back as its current one; the current one goes into history. */
  resumeDelegate(projectId: ID, conversationId: ID): void

  updateSettings(patch: Partial<Settings>): void
  /** A Claude account was removed: drop it from Settings and from every project and task that named it. */
  forgetAccount(id: ID): void
  /** Ticks a guide step that can't be read from the workspace itself. */
  markGuideStep(step: string): void
  /** Adds the sample project (tasks and a linked map) next to your own. */
  addSampleProject(): void
  replaceWorkspace(workspace: Workspace): void
}

export type ScopState = Workspace & UiState & Actions

// The desktop app starts clean; the browser preview starts with the sample project; the demo with its own workspace.
const initial = isDemo ? demoWorkspace().workspace : typeof window !== 'undefined' && window.scop ? emptyWorkspace() : seedWorkspace()

const here = (s: ScopState): Place => ({ projectId: s.activeProjectId, view: s.view })

/** The maps view you are on, or the one you left the maps on in this project. */
const lastMapsView = (s: ScopState): View | undefined =>
  s.view.kind === 'maps' ? s.view : historyAt(s.histories, { projectId: s.activeProjectId, view: { kind: 'maps' } }).left?.view

/** Whether Back or Forward has somewhere to go: what enables the header buttons and the shortcuts. */
export const canGo = (s: ScopState, direction: 'back' | 'forward') => canStepPage(s.histories, here(s), direction, (place) => placeExists(s, place))

export const useScop = create<ScopState>()((set, get) => {
  const patchTask = (taskId: ID, fn: (task: Task) => Task) =>
    set((s) => ({ tasks: s.tasks.map((t) => (t.id === taskId ? { ...fn(t), updatedAt: now() } : t)) }))

  const patchProject = (projectId: ID, fn: (project: Project) => Project) =>
    set((s) => ({ projects: s.projects.map((p) => (p.id === projectId ? fn(p) : p)) }))

  const projectOf = (taskId: ID) => {
    const task = get().tasks.find((t) => t.id === taskId)
    return task && get().projects.find((p) => p.id === task.projectId)
  }

  const travel = (direction: 'back' | 'forward') => {
    const s = get()
    const moved = stepPage(s.histories, here(s), direction, (place) => placeExists(s, place))
    if (moved) set({ histories: moved.histories, view: moved.place.view })
  }

  return {
    ...initial,
    activeProjectId: initial.projects[0].id,
    view: homeView(),
    sidebarOpen: loadSidebarLayout().open,
    paletteOpen: false,
    createTaskOpen: false,
    importOpen: false,
    newProjectOpen: false,
    shortcutsOpen: false,
    delegateOpen: false,
    histories: {},
    projectViews: {},

    navigate: (asked, options) =>
      set((s) => {
        const view = shownView(asked)
        const to = view.kind === 'maps' ? landOnMaps(view, s.projects.find((p) => p.id === s.activeProjectId)?.maps ?? [], lastMapsView(s)) : view
        if (options?.replace) return { view: to }
        return { view: to, histories: move(s.histories, here(s), { projectId: s.activeProjectId, view: to }) }
      }),
    goBack: () => travel('back'),
    goForward: () => travel('forward'),
    setUi: (patch) => set(patch),
    setProject: (projectId) =>
      set((s) => {
        const view: View = projectId === s.activeProjectId ? homeView() : viewOnEntering(s.projectViews, projectId, s)
        return {
          activeProjectId: projectId,
          view,
          focusedTaskId: undefined,
          projectViews: rememberView(s.projectViews, s.activeProjectId, s.view),
          histories: move(s.histories, here(s), { projectId, view }),
        }
      }),
    reorderProjects: (orderedIds) =>
      set((s) => {
        const ordered = orderedIds.map((id) => s.projects.find((p) => p.id === id)).filter((p): p is Project => !!p)
        // Anything the caller left out keeps its place at the end, so a stale order can never drop a project.
        return { projects: [...ordered, ...s.projects.filter((p) => !orderedIds.includes(p.id))] }
      }),

    addProject: (name, key) => {
      const project = createProject(name, key)
      set((s) => ({
        projects: [...s.projects, project],
        activeProjectId: project.id,
        view: homeView(),
        projectViews: rememberView(s.projectViews, s.activeProjectId, s.view),
      }))
      return project
    },
    updateProject: (projectId, patch) => patchProject(projectId, (p) => ({ ...p, ...patch })),
    deleteProject: (projectId) =>
      set((s) => {
        const projects = s.projects.filter((p) => p.id !== projectId)
        if (projects.length === 0) return s
        const removed = s.projects.find((p) => p.id === projectId)!
        const gone = new Map(s.tasks.filter((t) => t.projectId === projectId).map((t) => [t.id, keyOf(removed, t)]))
        return {
          projects,
          tasks: unlinkDeleted(linkBoardOf({ ...s, projects, tasks: s.tasks.filter((t) => t.projectId !== projectId) }), gone, linkNote),
          // Its Delegate's conversations stay, out of sight, so undoing the delete brings them back too.
          activeProjectId: s.activeProjectId === projectId ? projects[0].id : s.activeProjectId,
          view: homeView(),
        }
      }),

    addStatus: (projectId, status) => patchProject(projectId, (p) => ({ ...p, statuses: [...p.statuses, { ...status, id: newId() }] })),
    updateStatus: (projectId, statusId, patch) =>
      patchProject(projectId, (p) => ({ ...p, statuses: p.statuses.map((s) => (s.id === statusId ? { ...s, ...patch } : s)) })),
    reorderStatuses: (projectId, orderedIds) =>
      patchProject(projectId, (p) => ({ ...p, statuses: orderedIds.map((id) => p.statuses.find((s) => s.id === id)!).filter(Boolean) })),
    deleteStatus: (projectId, statusId, moveTasksTo) => {
      set((s) => ({ tasks: s.tasks.map((t) => (t.projectId === projectId && t.statusId === statusId ? { ...t, statusId: moveTasksTo } : t)) }))
      patchProject(projectId, (p) => ({ ...p, statuses: p.statuses.filter((s) => s.id !== statusId) }))
    },

    addTask: (projectId, fields) => {
      const project = get().projects.find((p) => p.id === projectId)!
      const task = createTask(project, fields)
      patchProject(projectId, (p) => ({ ...p, taskCounter: task.number }))
      set((s) => ({ tasks: [...s.tasks, task] }))
      return task
    },
    updateTask: (taskId, patch) => patchTask(taskId, (t) => ({ ...t, ...patch })),
    setTaskStatus: (taskId, statusId, by = 'user') =>
      patchTask(taskId, (t) =>
        t.statusId === statusId
          ? t
          : { ...t, statusId, thread: [...t.thread, { kind: 'status', id: newId(), createdAt: now(), from: t.statusId, to: statusId, by }] },
      ),
    deleteTask: (taskId) =>
      set((s) => {
        const removed = s.tasks.find((t) => t.id === taskId)
        const project = removed && s.projects.find((p) => p.id === removed.projectId)
        const tasks = s.tasks.filter((t) => t.id !== taskId)
        return {
          // Tasks that waited on it stop waiting (see shared/blockers.ts).
          tasks: removed && project ? unlinkDeleted(linkBoardOf({ ...s, tasks }), new Map([[taskId, keyOf(project, removed)]]), linkNote) : tasks,
          view: (s.view.kind === 'task' || s.view.kind === 'review') && s.view.taskId === taskId ? homeView() : s.view,
        }
      }),
    appendEntry: (taskId, entry) => patchTask(taskId, (t) => ({ ...t, thread: [...t.thread, entry] })),

    applyAgentEvent: (event) => {
      switch (event.type) {
        case 'entry':
          return patchTask(event.taskId, (t) =>
            t.thread.some((e) => e.id === event.entry.id) ? t : { ...t, thread: [...t.thread, event.entry] },
          )
        case 'entry-update':
          return patchTask(event.taskId, (t) => ({
            ...t,
            thread: t.thread.map((e) => (e.id === event.entryId ? ({ ...e, ...event.patch } as ThreadEntry) : e)),
          }))
        case 'agent':
          return patchTask(event.taskId, (t) => ({ ...t, agent: { ...t.agent, ...event.patch } }))
        case 'reads':
          return patchTask(event.taskId, (t) => ({ ...t, reads: mergeReads(t.reads, event.reads) }))
        case 'guide':
          return patchTask(event.taskId, (t) => {
            const review = t.review ?? { comments: [], counter: 0 }
            return { ...t, review: { ...review, guide: mergeGuide(review.guide, event.guide) } }
          })
        case 'material':
          return patchTask(event.taskId, (t) => {
            const review = t.review ?? { comments: [], counter: 0 }
            return { ...t, review: { ...review, materials: withMaterial(review.materials, event.material) } }
          })
        case 'brief':
          return patchTask(event.taskId, (t) => ({ ...t, review: { ...(t.review ?? { comments: [], counter: 0 }), brief: event.brief } }))
        case 'status': {
          const project = projectOf(event.taskId)
          const task = get().tasks.find((t) => t.id === event.taskId)
          if (!project || !task) return
          // "backlog" and the retired "todo" both mean "handed back unstarted": use whichever the board has.
          const target =
            project.statuses.find((s) => s.id === event.statusId) ??
            (event.category === 'active' ? agentColumnFor(project.statuses, task) : undefined) ??
            project.statuses.find((s) => s.category === event.category) ??
            (event.category === 'backlog' || event.category === 'todo' ? startingStatus(project) : undefined)
          if (target) get().setTaskStatus(event.taskId, target.id, 'agent')
        }
      }
    },

    addMap: (projectId, fields, files = []) => {
      const map: MindMap = { ...fields, id: newId(), createdAt: now() }
      patchProject(projectId, (p) => ({ ...p, maps: [...p.maps, map] }))
      if (!map.rootPath) set((s) => ({ mapFiles: { ...s.mapFiles, [map.id]: files } }))
      return map
    },
    updateMap: (projectId, mapId, patch) =>
      patchProject(projectId, (p) => ({ ...p, maps: p.maps.map((m) => (m.id === mapId ? { ...m, ...patch } : m)) })),
    deleteMap: (projectId, mapId) => {
      patchProject(projectId, (p) => {
        const removed = p.maps.find((m) => m.id === mapId)
        const ownSkills = removed?.kind === 'skills' && !!removed.rootPath && removed.rootPath === p.repoPath
        return { ...p, maps: p.maps.filter((m) => m.id !== mapId), ...(ownSkills && { skillsMapRemoved: removed.rootPath }) }
      })
      set((s) => {
        const { [mapId]: _removed, ...mapFiles } = s.mapFiles
        return { mapFiles, tasks: s.tasks.map((t) => ({ ...t, mapIds: t.mapIds.filter((id) => id !== mapId) })) }
      })
    },
    setMapFiles: (mapId, files) => set((s) => ({ mapFiles: { ...s.mapFiles, [mapId]: files } })),

    appendDelegateMessage: (projectId, message) => set((s) => ({ delegate: [...s.delegate, { ...message, projectId }] })),
    updateDelegateMessage: (messageId, fn) => set((s) => ({ delegate: s.delegate.map((m) => (m.id === messageId ? fn(m) : m)) })),
    archiveDelegate: (projectId) =>
      set((s) => ({
        delegate: s.delegate.filter((m) => m.projectId !== projectId),
        delegateHistory: withArchived(s.delegateHistory ?? [], projectId, conversationOf(s, projectId)),
      })),
    resumeDelegate: (projectId, conversationId) =>
      set((s) => {
        const conversation = s.delegateHistory?.find((c) => c.id === conversationId && c.projectId === projectId)
        if (!conversation) return s
        const rest = (s.delegateHistory ?? []).filter((c) => c.id !== conversationId)
        return {
          delegate: [...s.delegate.filter((m) => m.projectId !== projectId), ...conversation.messages.map((m) => ({ ...m, projectId }))],
          delegateHistory: withArchived(rest, projectId, conversationOf(s, projectId)),
        }
      }),

    updateSettings: (patch) => set((s) => ({ settings: { ...s.settings, ...patch } })),
    forgetAccount: (id) =>
      set((s) => {
        const next = forgetAccount(id, s.settings, s.projects, s.tasks)
        return { settings: { ...s.settings, ...next.settings }, projects: next.projects, tasks: next.tasks }
      }),
    markGuideStep: (step) =>
      set((s) => {
        const done = s.settings.guide?.done ?? []
        return done.includes(step) ? s : { settings: { ...s.settings, guide: { ...s.settings.guide, done: [...done, step] } } }
      }),
    addSampleProject: () => {
      const sample = sampleProject()
      set((s) => ({
        projects: [...s.projects, ...sample.projects],
        tasks: [...s.tasks, ...sample.tasks],
        mapFiles: { ...s.mapFiles, ...sample.mapFiles },
        activeProjectId: sample.projects[0].id,
        view: homeView(),
      }))
    },
    replaceWorkspace: (saved) =>
      set((s) => {
        // Saves from before each project had its own Delegate (or by an older build) have messages without a project.
        // A message to another Delegate that was waiting when Scop closed gets no answer now.
        const workspace = settleExchanges(migrateDelegates({ ...saved, delegate: saved.delegate ?? [] }))
        return {
          ...workspace,
          delegateHistory: workspace.delegateHistory ?? [],
          activeProjectId: workspace.projects.some((p) => p.id === s.activeProjectId) ? s.activeProjectId : workspace.projects[0]?.id,
        }
      }),
  }
})

/** The persisted part of the state. */
export function selectWorkspace(s: ScopState): Workspace {
  return { version: 1, projects: s.projects, tasks: s.tasks, devices: s.devices, mapFiles: s.mapFiles, delegate: s.delegate, delegateHistory: s.delegateHistory, settings: s.settings }
}

/** Conversations kept in history; the oldest drop off past this. */
const HISTORY_LIMIT = 100

function withArchived(history: DelegateConversation[], projectId: ID, messages: DelegateMessage[]): DelegateConversation[] {
  if (!messages.length) return history
  return [{ id: newId(), projectId, messages, endedAt: now() }, ...history].slice(0, HISTORY_LIMIT)
}

/* ───────── Delegate conversations ───────── */

/** A project's conversation with its Delegate, oldest first. */
export const conversationOf = (s: Pick<Workspace, 'delegate'>, projectId: ID): DelegateMessage[] => s.delegate.filter((m) => m.projectId === projectId)

/** The conversation of the project you're in: the one the Delegate shows. Same array while its messages stay the same. */
export const useConversation = () => useScop(useShallow((s) => conversationOf(s, s.activeProjectId)))

/* ───────── Selectors ───────── */

export const useActiveProject = () => useScop((s) => s.projects.find((p) => p.id === s.activeProjectId)!)

export const useTask = (taskId: ID | undefined) => useScop((s) => s.tasks.find((t) => t.id === taskId))

export const taskKey = (project: Pick<Project, 'key'>, task: Pick<Task, 'number'>) => `${project.key}-${task.number}`

/** What "blocked by" links are read against: the board, and whether Scop sees pull requests merge. */
export const linkBoardOf = (s: Pick<ScopState, 'tasks' | 'projects' | 'settings'>): LinkBoard => ({
  tasks: s.tasks,
  projects: s.projects,
  watchingPrs: prReviewModeOf(s.settings) !== 'off',
})

const linkNote = (text: string): ThreadEntry => ({ kind: 'event', id: newId(), createdAt: now(), text, tone: 'neutral' })

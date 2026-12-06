import type { DelegateToolCall, DelegateToolResult } from '@shared/bridge'
import { useScop } from '@/state/store'
import { openReview } from '@/features/review'
import { readMapFiles } from '@/features/maps'
import { openTask } from '../openTask'
import { findNote } from './notes'
import { fail, findProject, findTask, ok, unknownProject, type ToolContext } from './lookup'
import { findByName, namesOf } from './validate'

/** A command from the app's palette, as the Delegate sees it. */
export interface PaletteCommand {
  id: string
  title: string
  group: string
  when?: () => boolean
  run: () => void | Promise<void>
}

/** Commands that make no sense from inside the Delegate. */
const OFF_LIMITS = new Set(['delegate.toggle', 'delegate.undo', 'delegate.news', 'palette.open', 'dictation.toggle'])

let source: () => PaletteCommand[] = () => []

/** The app shell hands its command registry over, so the Delegate can run anything the palette can. */
export function provideCommands(commands: () => PaletteCommand[]): void {
  source = commands
}

/** Commands the Delegate may run now. */
export const availableCommands = () => source().filter((c) => !OFF_LIMITS.has(c.id) && (c.when?.() ?? true))

export async function runCommand({ id }: Extract<DelegateToolCall, { tool: 'run_command' }>['args']): Promise<DelegateToolResult> {
  const command = availableCommands().find((c) => c.id === id)
  if (!command) {
    const known = source().some((c) => c.id === id)
    return fail(known ? `"${id}" can't run right now (nothing it applies to is open).` : `There is no command "${id}". Use scop_get_state with focus "commands".`)
  }
  await command.run()
  return ok(`Ran “${command.title}”.`)
}

/** Points the main window somewhere. */
export async function show(args: Extract<DelegateToolCall, { tool: 'show' }>['args'], ctx: ToolContext): Promise<DelegateToolResult> {
  const store = useScop.getState()
  if (args.view === 'task' || args.view === 'review') {
    const found = args.taskKey ? findTask(args.taskKey) : undefined
    if (!found) return fail(`There is no task "${args.taskKey ?? ''}".`)
    if (args.view === 'review') {
      if (found.project.id !== store.activeProjectId) store.setProject(found.project.id)
      openReview(found.task.id)
      return ok(`Opened the review of ${found.key}.`, found.task.id)
    }
    openTask(found.project, found.task.id)
    return ok(`Opened ${found.key}.`, found.task.id)
  }

  const project = findProject(args.projectKey, ctx.projectId)
  if (!project) return unknownProject(args.projectKey)
  if (project.id !== store.activeProjectId) useScop.getState().setProject(project.id)
  const navigate = useScop.getState().navigate

  switch (args.view) {
    case 'board':
      navigate({ kind: 'board' })
      return ok(`Showing the ${project.name} board.`)
    case 'maps': {
      const map = args.mapName ? findByName(project.maps, args.mapName) : undefined
      if (args.mapName && !map) return fail(`${project.key} has no mind map "${args.mapName}". Maps: ${namesOf(project.maps)}.`)
      const path = map && args.notePath ? (await readMapFiles(map).then((files) => findNote(files, args.notePath!)).catch(() => undefined))?.path : undefined
      if (args.notePath && !path) return fail(`${map ? map.name : 'Name the map with mapName: it'} has no note "${args.notePath}".`)
      navigate({ kind: 'maps', mapId: map?.id, path })
      return ok(path ? `Showing ${path} in ${map!.name}.` : map ? `Showing ${map.name}.` : 'Showing the mind maps.')
    }
    case 'agents':
      navigate({ kind: 'agents' })
      return ok('Showing the agents.')
    case 'guide':
      navigate({ kind: 'guide' })
      return ok('Showing the getting-started guide.')
    case 'settings':
      navigate({ kind: 'settings', section: args.section })
      return ok(`Showing ${args.section ?? 'general'} settings.`)
  }
}

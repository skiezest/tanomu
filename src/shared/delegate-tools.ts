import type { DelegateUpdateMode } from './delegate-updates'
import type { Effort } from './effort'
import type { DelegateScope } from './product'
import type { ProposedNoteInput } from './proposals'
import type { AccentName, Priority, QuestionOption, Settings, StatusCategory, TaskKind } from './types'

/**
 * The Delegate's tools, as the UI receives them. The Scop MCP server validates
 * the shapes (zod, src/main/delegate/mcp-tools.ts); main checks folders on disk;
 * the renderer resolves names against the workspace and applies the change.
 * A handful of generic tools rather than one per button, so the surface stays
 * small: everything in the app can still be reached through them.
 */

/** What `get_state` can look at. */
export const STATE_FOCUSES = ['board', 'inbox', 'task', 'projects', 'settings', 'maps', 'machines', 'commands', 'sessions'] as const
export type StateFocus = (typeof STATE_FOCUSES)[number]

export const TASK_ACTIONS = ['start', 'stop', 'answer', 'approve', 'send_back', 'delete', 'allow', 'always_allow', 'deny'] as const
export type TaskAction = (typeof TASK_ACTIONS)[number]

export const SHOW_VIEWS = ['board', 'task', 'review', 'maps', 'agents', 'guide', 'settings'] as const
export type ShowView = (typeof SHOW_VIEWS)[number]

export const SETTINGS_SECTIONS = ['general', 'agents', 'accounts', 'project', 'statuses', 'integrations', 'devices', 'shortcuts', 'design', 'about'] as const

/** What `manage_map` can do. link / unlink give a map to tasks as context, so they need the board. */
export const MAP_ACTIONS = ['create', 'rename', 'delete', 'link', 'unlink', 'write_note', 'edit_note', 'delete_note'] as const
export type MapAction = (typeof MAP_ACTIONS)[number]

/** Passed as a folder to open the native folder picker instead of naming a path. */
export const PICK_FOLDER = 'pick'

/** The settings the Delegate may change, by their user-facing meaning. */
export interface SettingsEdit {
  theme?: Settings['theme']
  provider?: NonNullable<Settings['provider']>
  /** Claude model for agent runs; "" for Claude Code's default. */
  claudeModel?: string
  /** Codex model; "" for Codex's default. */
  codexModel?: string
  permissionMode?: Settings['permissionMode']
  /** How hard task agents (and the Delegate, unless it has its own) think; "" for the default, High. */
  effort?: Effort | ''
  /** The Delegate's own effort; "" to follow `effort`. */
  delegateEffort?: Effort | ''
  guide?: 'show' | 'hide'
  /** Which tasks the Delegate reports on without being asked. */
  delegateUpdates?: DelegateUpdateMode
}

export type DelegateToolCall =
  | { tool: 'get_state'; args: { focus: StateFocus; projectKey?: string; taskKey?: string; status?: string; search?: string } }
  | {
      tool: 'create_task'
      args: {
        title: string
        projectKey?: string
        description?: string
        /** The user's own words this task comes from, verbatim; shown first in the description. */
        asked?: string
        priority?: Priority
        labels?: string[]
        kind?: TaskKind
        mapNames?: string[]
        /** Names of files the user attached this turn to put on the task. */
        attachments?: string[]
        /** Start the task's agent right away. Defaults to true. */
        start?: boolean
        /** Keys of tasks whose work this one builds on: it waits in the Inbox until they are merged, then starts. */
        blockedBy?: string[]
      }
    }
  | {
      tool: 'update_task'
      args: {
        taskKeys: string[]
        title?: string
        description?: string
        priority?: Priority
        /** Replaces the labels. */
        labels?: string[]
        addLabels?: string[]
        removeLabels?: string[]
        status?: string
        kind?: TaskKind
        /** Replaces the linked mind maps. */
        mapNames?: string[]
        /** Replaces the tasks these wait on, by key; [] unlinks them all. */
        blockedBy?: string[]
      }
    }
  | {
      tool: 'import_sessions'
      args: {
        /** Session ids from get_state "sessions". */
        sessionIds: string[]
        projectKey?: string
        /** Hand each session its first Scop turn now. Defaults to true. */
        start?: boolean
      }
    }
  | { tool: 'task_action'; args: { taskKeys: string[]; action: TaskAction; text?: string } }
  | { tool: 'update_settings'; args: SettingsEdit }
  | {
      tool: 'manage_project'
      args: {
        action: 'create' | 'update' | 'delete'
        projectKey?: string
        name?: string
        key?: string
        color?: AccentName
        /** A path, "pick" for the folder picker, or "" to clear it. */
        folder?: string
        /** update: finished tasks skip Review, Scop approving them itself (ApproveSetting.skipReview). */
        skipReview?: boolean
      }
    }
  | {
      tool: 'manage_status'
      args: {
        action: 'add' | 'update' | 'delete'
        projectKey?: string
        name: string
        newName?: string
        category?: StatusCategory
        color?: AccentName
        /** 1-based column position. */
        position?: number
        /** Delete: where its tasks go. */
        moveTasksTo?: string
        /** What an agent must do for a task to pass the column; "" clears them. */
        instructions?: string
      }
    }
  | {
      tool: 'manage_label'
      args: { action: 'add' | 'update' | 'delete'; projectKey?: string; name: string; newName?: string; color?: AccentName }
    }
  | {
      tool: 'manage_map'
      args: {
        action: MapAction
        projectKey?: string
        name: string
        newName?: string
        /** create: a codebase folder makes a skills map that mirrors its skill files. */
        folder?: string
        /** link / unlink: tasks to give (or take away) the map as context. */
        taskKeys?: string[]
        /** write_note, edit_note, delete_note: path inside the map, e.g. "decisions.md". */
        notePath?: string
        /** write_note: markdown. Replaces the note, or creates it. */
        noteContent?: string
        /** edit_note: the exact passage to replace, which must appear once in the note. */
        oldText?: string
        /** edit_note: what goes in its place. */
        newText?: string
      }
    }
  /** One note in full, with what it links to and what links to it. */
  | { tool: 'read_note'; args: { mapName: string; notePath: string; projectKey?: string } }
  /** Notes whose title, path or text match the words, across a project's maps or one of them. */
  | { tool: 'search_notes'; args: { query: string; mapName?: string; projectKey?: string } }
  /** A map's gaps, orphans and likely duplicates (src/renderer/src/features/maps/health.ts). */
  | { tool: 'check_map'; args: { mapName?: string; projectKey?: string } }
  /**
   * New notes for a map, proposed before they're written (a new branch): a checklist with Add branch under the
   * reply, and ghost notes on the map's graph hanging off `from` until the user answers (shared/proposals.ts).
   */
  | { tool: 'propose_branch'; args: { mapName: string; from?: string; notes: ProposedNoteInput[]; title?: string; projectKey?: string } }
  | { tool: 'manage_machine'; args: { action: 'add' | 'rename' | 'remove'; name: string; newName?: string; url?: string } }
  | { tool: 'follow_tasks'; args: { taskKeys?: string[]; all?: boolean } }
  | { tool: 'run_command'; args: { id: string } }
  | {
      tool: 'message_delegate'
      args: {
        /** The other project, by key or name. */
        projectKey: string
        /** What to ask or hand over, in a few sentences. */
        message: string
      }
    }
  | { tool: 'ask_user'; args: { question: string; options: QuestionOption[]; multiple?: boolean } }
  /** A snippet of UI under the reply, checked by parseSnippet (snippets.ts) where it is drawn. */
  | { tool: 'show_snippet'; args: { snippet: unknown } }
  | {
      tool: 'show'
      args: { view: ShowView; projectKey?: string; taskKey?: string; mapName?: string; /** maps: a note to open in the map. */ notePath?: string; section?: (typeof SETTINGS_SECTIONS)[number] }
    }

export type DelegateToolName = DelegateToolCall['tool']

/** The user's words lead the description as a quote, then the Delegate's brief. */
export function withAsked(asked: string | undefined, description: string | undefined): string {
  const words = asked?.trim()
  const brief = description?.trim() ?? ''
  if (!words || brief.includes(words)) return brief
  const quote = words.split('\n').map((line) => `> ${line}`.trimEnd()).join('\n')
  return brief ? `${quote}\n\n${brief}` : quote
}

/* ───────── What a Delegate without the board may do ───────── */

/**
 * With the board off (shared/product), the Delegate looks after mind maps and skills: it reads and searches notes,
 * writes, edits and links them, shapes maps and points out what's missing. Nothing that files, routes or runs tasks,
 * and nothing about the agents that would run them.
 */
export const MAPS_TOOLS = ['get_state', 'read_note', 'search_notes', 'check_map', 'propose_branch', 'manage_map', 'manage_project', 'update_settings', 'run_command', 'show', 'ask_user', 'show_snippet'] as const satisfies readonly DelegateToolName[]
export const MAPS_STATE_FOCUSES = ['maps', 'projects', 'settings', 'commands'] as const satisfies readonly StateFocus[]
export const MAPS_SHOW_VIEWS = ['maps', 'settings'] as const satisfies readonly ShowView[]
export const MAPS_SETTINGS_SECTIONS = ['general', 'accounts', 'project', 'shortcuts', 'design', 'about'] as const satisfies readonly (typeof SETTINGS_SECTIONS)[number][]
export const MAPS_MAP_ACTIONS = ['create', 'rename', 'delete', 'write_note', 'edit_note', 'delete_note'] as const satisfies readonly MapAction[]
/** The settings a Delegate without the board may change: how Tanomu looks, and how hard it thinks. */
export const MAPS_SETTINGS: readonly (keyof SettingsEdit)[] = ['theme', 'delegateEffort']

const has = (list: readonly string[], value: string | undefined) => value !== undefined && list.includes(value)

/**
 * Why a tool call is outside what this Delegate may do, or undefined when it may. The MCP server only offers a
 * Delegate its own tools (src/main/delegate/mcp-tools.ts); this is the same rule where the calls are carried out.
 */
export function toolRefusal(call: DelegateToolCall, scope: DelegateScope): string | undefined {
  if (scope === 'board') return undefined
  const noBoard = 'Tanomu has no board for now, so there are no tasks or agents to act on.'
  if (!has(MAPS_TOOLS, call.tool)) return noBoard
  switch (call.tool) {
    case 'get_state':
      return has(MAPS_STATE_FOCUSES, call.args.focus) ? undefined : `${noBoard} Read ${MAPS_STATE_FOCUSES.join(', ')}.`
    case 'show':
      if (!has(MAPS_SHOW_VIEWS, call.args.view)) return `${noBoard} Show the maps or settings.`
      return call.args.section && !has(MAPS_SETTINGS_SECTIONS, call.args.section) ? `There is no ${call.args.section} page in Settings for now.` : undefined
    case 'manage_map':
      return has(MAPS_MAP_ACTIONS, call.args.action) ? undefined : `${noBoard} Maps can't be linked to tasks.`
    case 'manage_project':
      return call.args.skipReview !== undefined || call.args.key !== undefined ? `${noBoard} A project's key and review only matter for tasks.` : undefined
    case 'update_settings': {
      const other = Object.entries(call.args)
        .filter(([key, value]) => value !== undefined && !MAPS_SETTINGS.includes(key as keyof SettingsEdit))
        .map(([key]) => key)
      return other.length ? `Those settings are for agents on the board, which is off for now: ${other.join(', ')}.` : undefined
    }
    default:
      return undefined
  }
}

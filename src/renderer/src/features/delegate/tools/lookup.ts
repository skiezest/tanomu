import type { DelegateToolCall, DelegateToolResult } from '@shared/bridge'
import type { Attachment, ID, Project, Task } from '@shared/types'
import { taskKey, useScop } from '@/state/store'
import { parseTaskKey, sameName } from './validate'

/** What every tool gets: the turn it belongs to, the project whose Delegate is acting, and the files attached to its message. */
export interface ToolContext {
  turnId: ID
  /** The project whose conversation the turn is in: where a call that names no project acts. */
  projectId: ID
  files: Attachment[]
  /** Set when the turn answers another project's Delegate: that project, so what it files says who asked. */
  from?: { key: string; name: string }
  /** Set when the turn answers one of this project's tasks: its key, so what it files says which task asked. */
  fromTask?: string
  /** Messages another project's Delegate and waits for its reply (delegate.ts owns the turns). */
  messageDelegate?: (args: Extract<DelegateToolCall, { tool: 'message_delegate' }>['args'], ctx: ToolContext) => Promise<DelegateToolResult>
}

export const ok = (text: string, taskId?: ID): DelegateToolResult => ({ ok: true, text, taskId })
export const fail = (text: string): DelegateToolResult => ({ ok: false, text })

export const projectKeys = () =>
  useScop
    .getState()
    .projects.map((p) => p.key)
    .join(', ')

/** By key or name; with none given, the project whose Delegate is acting (`home`), else the active one. */
export function findProject(keyOrName: string | undefined, home?: ID): Project | undefined {
  const { projects, activeProjectId } = useScop.getState()
  if (!keyOrName?.trim()) return projects.find((p) => p.id === (home ?? activeProjectId))
  return projects.find((p) => sameName(p.key, keyOrName)) ?? projects.find((p) => sameName(p.name, keyOrName))
}

export const unknownProject = (key: string | undefined) => fail(`There is no project "${key}". Projects: ${projectKeys()}.`)

export interface FoundTask {
  task: Task
  project: Project
  key: string
}

/** Resolves an identifier like "SCP-12". */
export function findTask(key: string): FoundTask | undefined {
  const parsed = parseTaskKey(key)
  const project = parsed && findProject(parsed.projectKey)
  const task = project && useScop.getState().tasks.find((t) => t.projectId === project.id && t.number === parsed.number)
  return task && project ? { task, project, key: taskKey(project, task) } : undefined
}

/** Every task the keys name, or the keys that name nothing. */
export function findTasks(keys: readonly string[]): { found: FoundTask[] } | { missing: string[] } {
  const results = keys.map((key) => ({ key, found: findTask(key) }))
  const missing = results.filter((r) => !r.found).map((r) => r.key)
  return missing.length ? { missing } : { found: results.map((r) => r.found!) }
}

export const unknownTasks = (keys: string[]) => fail(`There is no task ${keys.map((k) => `"${k}"`).join(', ')}. Use scop_get_state to find the keys.`)

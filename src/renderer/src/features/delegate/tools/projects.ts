import { canStop } from '@shared/agent-stop'
import { createElement } from 'react'
import type { DelegateToolCall, DelegateToolResult } from '@shared/bridge'
import { PICK_FOLDER } from '@shared/delegate-tools'
import type { Project } from '@shared/types'
import { approveSettingOf, skipsReview } from '@shared/approval'
import { bridge } from '@/bridge'
import { Button, dismissToast, toast } from '@/ds'
import { stopAgent } from '@/features/board'
import { useScop } from '@/state/store'
import { askToConfirm, canUndo, recordChange, undoChange } from '../changes'
import { fail, findProject, ok, unknownProject, type ToolContext } from './lookup'
import { checkProjectKey, deriveKey, isAccent } from './validate'

type Args = Extract<DelegateToolCall, { tool: 'manage_project' }>['args']

/**
 * Projects: create, rename, re-key, recolor, point at a codebase, delete.
 * Folders arrive already checked by main (or as "pick" in the browser build,
 * where the picker answers that it needs the desktop app).
 */
export async function manageProject(args: Args, ctx: ToolContext): Promise<DelegateToolResult> {
  switch (args.action) {
    case 'create':
      return create(args, ctx)
    case 'update': {
      const project = findProject(args.projectKey, ctx.projectId)
      return project ? update(project, args, ctx) : unknownProject(args.projectKey)
    }
    case 'delete': {
      const project = findProject(args.projectKey, ctx.projectId)
      return project ? remove(project, ctx) : unknownProject(args.projectKey)
    }
  }
}

async function create(args: Args, ctx: ToolContext): Promise<DelegateToolResult> {
  const name = args.name?.trim()
  if (!name) return fail('Give the new project a name.')
  const taken = useScop.getState().projects.map((p) => p.key)
  const key = args.key ? checkProjectKey(args.key, taken) : { ok: true as const, value: deriveKey(name, taken) }
  if (!key.ok) return fail(key.error)
  const folder = await resolveFolder(args.folder)
  if (folder && !folder.ok) return fail(folder.error)

  const store = useScop.getState()
  const project = store.addProject(name, key.value)
  store.updateProject(project.id, { ...(isAccent(args.color) && { color: args.color }), ...(folder?.value && { repoPath: folder.value }) })
  recordChange(ctx.turnId, `Created project ${name} (${key.value})${folder?.value ? ` · ${folder.value}` : ''}`, () => useScop.getState().deleteProject(project.id))
  return ok(`Created ${name} with key ${key.value}${folder?.value ? ` in ${folder.value}` : ''}, and switched to its board.`)
}

async function update(project: Project, args: Args, ctx: ToolContext): Promise<DelegateToolResult> {
  const patch: Partial<Project> = {}
  const parts: string[] = []

  if (args.name?.trim() && args.name.trim() !== project.name) {
    patch.name = args.name.trim()
    parts.push(`name “${patch.name}”`)
  }
  if (args.key && args.key.toUpperCase() !== project.key) {
    const key = checkProjectKey(args.key, useScop.getState().projects.filter((p) => p.id !== project.id).map((p) => p.key))
    if (!key.ok) return fail(key.error)
    patch.key = key.value
    parts.push(`key ${project.key} → ${key.value}`)
  }
  if (args.color && args.color !== project.color) {
    patch.color = args.color
    parts.push(`color ${args.color}`)
  }
  if (args.folder !== undefined) {
    const folder = await resolveFolder(args.folder)
    if (folder && !folder.ok) return fail(folder.error)
    const repoPath = folder?.value || undefined
    if (repoPath !== project.repoPath) {
      patch.repoPath = repoPath
      parts.push(repoPath ? `folder ${repoPath}` : 'no folder')
    }
  }
  if (args.skipReview !== undefined && args.skipReview !== skipsReview(project)) {
    patch.onApprove = { ...approveSettingOf(project), skipReview: args.skipReview }
    parts.push(args.skipReview ? `finished tasks skip review (${skipReviewEffect(project)})` : 'finished tasks stop in Review again')
  }
  if (!parts.length) return ok(`Nothing to change: ${project.name} already looks like that.`)

  const before: Partial<Project> = Object.fromEntries(Object.keys(patch).map((field) => [field, project[field as keyof Project]]))
  useScop.getState().updateProject(project.id, patch)
  recordChange(ctx.turnId, `${project.name} · ${parts.join(', ')}`, () => useScop.getState().updateProject(project.id, before))
  return ok(`Updated ${patch.name ?? project.name}: ${parts.join(', ')}.`)
}

function remove(project: Project, ctx: ToolContext): DelegateToolResult {
  const { projects, tasks } = useScop.getState()
  if (projects.length === 1) return fail(`${project.name} is the only project, and Tanomu needs one. Create another first.`)
  const owned = tasks.filter((t) => t.projectId === project.id)
  const count = owned.length ? ` and its ${owned.length} task${owned.length === 1 ? '' : 's'}` : ''

  askToConfirm(ctx.turnId, `Delete project ${project.name}${count}`, (row) => {
    const latest = useScop.getState()
    const snapshot = { project: latest.projects.find((p) => p.id === project.id)!, tasks: latest.tasks.filter((t) => t.projectId === project.id) }
    for (const task of snapshot.tasks) if (canStop(task.agent)) void stopAgent(task.id)
    latest.deleteProject(project.id)
    // This conversation was the project's own, and goes out of sight with it, row and all: the undo comes along in a toast.
    if (project.id === ctx.projectId) {
      let shown = ''
      const undo = () => {
        dismissToast(shown)
        if (!canUndo(row.changeId)) return
        undoChange(row.messageId, row.changeId)
        useScop.getState().setProject(project.id)
      }
      shown = toast({ title: `Deleted ${project.name}`, action: createElement(Button, { size: 'sm', variant: 'secondary', onClick: undo }, 'Undo') }, 8000)
    }
    // The project and its tasks come back as they were, with their agents stopped.
    return () =>
      useScop.setState((s) => ({
        projects: [...s.projects, snapshot.project],
        tasks: [...s.tasks, ...snapshot.tasks.map((t) => (['running', 'queued'].includes(t.agent.state) ? { ...t, agent: { ...t.agent, state: 'stopped' as const, activity: undefined } } : t))],
      }))
  })
  return ok(`Waiting for the user to confirm deleting ${project.name}${count} in Tanomu. Nothing is deleted yet; do not call this again.`)
}

/** What finishing a task does in a project that skips review, in the Delegate's words. */
function skipReviewEffect(project: Project): string {
  switch (approveSettingOf(project).action) {
    case 'merge-branch':
      return 'Tanomu merges each task’s branch and moves it to Done'
    case 'merge-pr':
      return 'Tanomu merges each task’s PR and moves it to Done'
    case 'ready':
      return 'Tanomu marks each task’s draft PR ready and moves it to Done'
    case 'agent':
      return 'the agent does the approval instructions and the card moves to Done'
    case 'done':
      return 'cards move straight to Done'
  }
}

/** The folder to use: "" clears, "pick" opens the picker here (main already resolved it in the desktop app). */
export async function resolveFolder(folder: string | undefined): Promise<{ ok: true; value: string } | { ok: false; error: string } | undefined> {
  if (folder === undefined) return undefined
  if (folder.trim() !== PICK_FOLDER) return { ok: true, value: folder.trim() }
  if (bridge.platform !== 'electron') return { ok: false, error: 'The folder picker needs the Tanomu desktop app. Ask the user for the folder path instead.' }
  const picked = await bridge.files.pickFolder()
  return picked ? { ok: true, value: picked } : { ok: false, error: 'The user closed the folder picker. Nothing changed.' }
}

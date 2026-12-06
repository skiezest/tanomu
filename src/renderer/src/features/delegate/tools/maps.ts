import type { DelegateToolCall, DelegateToolResult } from '@shared/bridge'
import type { MindMap, Project } from '@shared/types'
import { noteTitle, readMapFiles, readNote, removeNote, traceNotes, writeNote } from '@/features/maps'
import { now } from '@/state/ids'
import { useScop } from '@/state/store'
import { askToConfirm, recordChange } from '../changes'
import { fail, findProject, findTasks, ok, unknownProject, unknownTasks, type ToolContext } from './lookup'
import { resolveFolder } from './projects'
import { checkNotePath, findByName, namesOf } from './validate'

type Args = Extract<DelegateToolCall, { tool: 'manage_map' }>['args']

/** Mind maps: create, rename, delete, link to tasks, and write, edit and delete their notes. */
export async function manageMap(args: Args, ctx: ToolContext): Promise<DelegateToolResult> {
  const project = findProject(args.projectKey, ctx.projectId)
  if (!project) return unknownProject(args.projectKey)
  if (args.action === 'create') return create(project, args, ctx)

  const map = findByName(project.maps, args.name)
  if (!map) return fail(`${project.key} has no mind map "${args.name}". Maps: ${namesOf(project.maps)}.`)
  const store = useScop.getState()

  switch (args.action) {
    case 'rename': {
      const name = args.newName?.trim()
      if (!name) return fail('Pass the new name as newName.')
      store.updateMap(project.id, map.id, { name })
      recordChange(ctx.turnId, `Mind map ${map.name} → ${name}`, () => useScop.getState().updateMap(project.id, map.id, { name: map.name }))
      return ok(`Renamed ${map.name} to ${name}.`)
    }
    case 'link':
    case 'unlink':
      return link(project, map, args, ctx)
    case 'write_note':
      return writeNoteTool(map, args, ctx)
    case 'edit_note':
      return editNote(map, args, ctx)
    case 'delete_note':
      return deleteNote(map, args, ctx)
    case 'delete': {
      const files = map.rootPath ? ' (its files on disk stay)' : ''
      askToConfirm(ctx.turnId, `Delete mind map ${map.name}${files}`, () => {
        const before = useScop.getState()
        const snapshot = { files: before.mapFiles[map.id], links: before.tasks.filter((t) => t.mapIds.includes(map.id)).map((t) => t.id) }
        before.deleteMap(project.id, map.id)
        return () =>
          useScop.setState((s) => ({
            projects: s.projects.map((p) => (p.id === project.id ? { ...p, maps: [...p.maps, map] } : p)),
            mapFiles: snapshot.files ? { ...s.mapFiles, [map.id]: snapshot.files } : s.mapFiles,
            tasks: s.tasks.map((t) => (snapshot.links.includes(t.id) ? { ...t, mapIds: [...t.mapIds, map.id] } : t)),
          }))
      })
      return ok(`Waiting for the user to confirm deleting ${map.name} in Tanomu. Do not call this again.`)
    }
  }
}

async function create(project: Project, args: Args, ctx: ToolContext): Promise<DelegateToolResult> {
  const name = args.name.trim()
  if (project.maps.some((m) => m.name.toLowerCase() === name.toLowerCase())) return fail(`${project.key} already has a mind map "${name}".`)
  const folder = await resolveFolder(args.folder)
  if (folder && !folder.ok) return fail(folder.error)

  const store = useScop.getState()
  const map = folder?.value
    ? store.addMap(project.id, { name, kind: 'skills', rootPath: folder.value })
    : store.addMap(project.id, { name, kind: 'notes' }, [{ path: 'index.md', content: `# ${name}\n`, updatedAt: now() }])
  recordChange(ctx.turnId, `Created mind map ${name}${folder?.value ? ` from ${folder.value}` : ''}`, () => useScop.getState().deleteMap(project.id, map.id))
  return ok(`Created the ${map.kind} map ${name} in ${project.name}.`)
}

function link(project: Project, map: MindMap, args: Args, ctx: ToolContext): DelegateToolResult {
  if (!args.taskKeys?.length) return fail('Pass the tasks to link as taskKeys.')
  const resolved = findTasks(args.taskKeys)
  if ('missing' in resolved) return unknownTasks(resolved.missing)
  const others = resolved.found.filter((f) => f.project.id !== project.id)
  if (others.length) return fail(`${others.map((f) => f.key).join(', ')} ${others.length === 1 ? 'is' : 'are'} in another project; maps only link within ${project.key}.`)

  const linking = args.action === 'link'
  const before = new Map(resolved.found.map(({ task }) => [task.id, task.mapIds]))
  const store = useScop.getState()
  for (const { task } of resolved.found) {
    const mapIds = linking ? [...new Set([...task.mapIds, map.id])] : task.mapIds.filter((id) => id !== map.id)
    store.updateTask(task.id, { mapIds })
  }
  const keys = resolved.found.map((f) => f.key).join(', ')
  recordChange(ctx.turnId, `${map.name} ${linking ? 'linked to' : 'unlinked from'} ${keys}`, () => {
    for (const [taskId, mapIds] of before) useScop.getState().updateTask(taskId, { mapIds })
  })
  return ok(`${linking ? 'Linked' : 'Unlinked'} ${map.name} ${linking ? 'to' : 'from'} ${keys}.`)
}

async function writeNoteTool(map: MindMap, args: Args, ctx: ToolContext): Promise<DelegateToolResult> {
  const path = checkNotePath(args.notePath)
  if (!path.ok) return fail(path.error)
  if (args.noteContent === undefined) return fail('Pass the note as noteContent.')
  const previous = await readNote(map, path.value)
  await writeNote(map, path.value, args.noteContent)
  traceNotes(map.id, 'new', [{ path: path.value, title: noteTitle({ path: path.value, content: args.noteContent }) }])
  recordChange(ctx.turnId, `${previous === undefined ? 'Added' : 'Updated'} ${map.name}/${path.value}`, () => void restore(map, path.value, previous), { mapId: map.id, path: path.value })
  return ok(`Wrote ${path.value} in ${map.name}.`)
}

/** Replaces one passage of a note, so a [[link]] or a fixed line doesn't mean rewriting the whole note. */
async function editNote(map: MindMap, args: Args, ctx: ToolContext): Promise<DelegateToolResult> {
  const path = checkNotePath(args.notePath)
  if (!path.ok) return fail(path.error)
  if (!args.oldText || args.newText === undefined) return fail('Pass the passage to replace as oldText and what goes in its place as newText.')
  const current = await readNote(map, path.value)
  if (current === undefined) return fail(`${map.name} has no note ${path.value}.`)
  const times = current.split(args.oldText).length - 1
  if (times === 0) return fail(`That passage isn't in ${path.value} as written. Read the note again with scop_read_note and copy it exactly.`)
  if (times > 1) return fail(`That passage appears ${times} times in ${path.value}. Include more of the text around it so it appears once.`)
  const edited = current.replace(args.oldText, () => args.newText!)
  await writeNote(map, path.value, edited)
  traceNotes(map.id, 'new', [{ path: path.value, title: noteTitle({ path: path.value, content: edited }) }])
  recordChange(ctx.turnId, `Edited ${map.name}/${path.value}`, () => void restore(map, path.value, current), { mapId: map.id, path: path.value })
  return ok(`Edited ${path.value} in ${map.name}.`)
}

/** Deleting a note waits for the user, like deleting a map; once done, Undo writes it back. */
async function deleteNote(map: MindMap, args: Args, ctx: ToolContext): Promise<DelegateToolResult> {
  const path = checkNotePath(args.notePath)
  if (!path.ok) return fail(path.error)
  const files = await readMapFiles(map)
  if (!files.some((f) => f.path === path.value)) return fail(`${map.name} has no note ${path.value}.`)
  askToConfirm(ctx.turnId, `Delete ${map.name}/${path.value}`, async () => {
    const content = await readNote(map, path.value)
    await removeNote(map, path.value)
    return content === undefined ? undefined : () => void writeNote(map, path.value, content)
  })
  return ok(`Waiting for the user to confirm deleting ${path.value} in Tanomu. Do not call this again.`)
}

/** Puts a note back as it was before a change: its old text, or gone if it didn't exist. */
async function restore(map: MindMap, path: string, previous: string | undefined): Promise<void> {
  await (previous === undefined ? removeNote(map, path) : writeNote(map, path, previous))
}

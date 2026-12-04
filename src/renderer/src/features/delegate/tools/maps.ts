import type { DelegateToolCall, DelegateToolResult } from '@shared/bridge'
import type { MapFile, MindMap, Project } from '@shared/types'
import { bridge } from '@/bridge'
import { now } from '@/state/ids'
import { useScop } from '@/state/store'
import { askToConfirm, recordChange } from '../changes'
import { fail, findProject, findTasks, ok, unknownProject, unknownTasks, type ToolContext } from './lookup'
import { resolveFolder } from './projects'
import { checkNotePath, findByName, namesOf } from './validate'

type Args = Extract<DelegateToolCall, { tool: 'manage_map' }>['args']

/** Mind maps: create, rename, delete, link to tasks, and write notes into them. */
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
      return writeNote(map, args, ctx)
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

async function writeNote(map: MindMap, args: Args, ctx: ToolContext): Promise<DelegateToolResult> {
  const path = checkNotePath(args.notePath)
  if (!path.ok) return fail(path.error)
  if (args.noteContent === undefined) return fail('Pass the note as noteContent.')
  const content = args.noteContent

  if (map.rootPath) {
    const root = map.rootPath
    const previous = (await bridge.maps.list(root).catch(() => [] as MapFile[])).find((f) => f.path === path.value)
    await bridge.maps.write(root, path.value, content)
    recordChange(ctx.turnId, `${previous ? 'Updated' : 'Added'} ${map.name}/${path.value}`, () => {
      void (previous ? bridge.maps.write(root, path.value, previous.content) : bridge.maps.remove(root, path.value))
    })
  } else {
    const files = useScop.getState().mapFiles[map.id] ?? []
    const exists = files.some((f) => f.path === path.value)
    const file = { path: path.value, content, updatedAt: now() }
    useScop.getState().setMapFiles(map.id, exists ? files.map((f) => (f.path === path.value ? file : f)) : [...files, file])
    recordChange(ctx.turnId, `${exists ? 'Updated' : 'Added'} ${map.name}/${path.value}`, () => useScop.getState().setMapFiles(map.id, files))
  }
  return ok(`Wrote ${path.value} in ${map.name}.`)
}

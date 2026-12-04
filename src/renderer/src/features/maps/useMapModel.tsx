import { useCallback, useMemo } from 'react'
import type { MindMap } from '@shared/types'
import { Button, toast } from '@/ds'
import { useScop } from '@/state/store'
import { dirName, fileName, isSkillFile, noteTitle, pathForTarget, retargetLinks, stripExtension, uniquePath, type MapGraph } from './links'
import { useMapGraph } from './mapGraph'
import { importPath, isNoteFile, planMove, type NoteDrag } from './move'
import { useMapFiles, type MapFilesApi } from './useMapFiles'

/**
 * Everything the three panes share for one map: its files, the link graph and
 * the file operations, with navigation going through the store so the sidebar,
 * command palette and back/forward all see the same location.
 */
export interface MapModel extends MapFilesApi {
  map: MindMap
  graph: MapGraph
  /** Display titles by path (skill names for SKILL.md files). */
  titles: Map<string, string>
  open(path: string): void
  /** Shows the map with no note open. */
  close(): void
  /** Follows a [[link]], creating the note when it is missing. */
  openTarget(target: string): void
  newFile(folder?: string): Promise<string>
  /** Folders exist through their files, so a new folder starts with an empty note. Returns the folder path. */
  newFolder(): Promise<string>
  renameFolder(from: string, name: string): Promise<void>
  renameFile(from: string, name: string): Promise<string | undefined>
  deleteFile(path: string): Promise<void>
  /** Moves a file or folder into `folder` ('' is the root), by dragging it there. */
  move(drag: Pick<NoteDrag, 'kind' | 'path'>, folder: string): Promise<void>
  /** Markdown and text files dropped in from Finder become notes in `folder`. */
  importNotes(dropped: File[], folder: string): Promise<void>
}

export function useMapModel(map: MindMap): MapModel {
  const api = useMapFiles(map)
  const navigate = useScop((s) => s.navigate)
  const { files } = api

  const graph = useMapGraph(map.id, files, map.kind)
  const titles = useMemo(() => new Map(files.map((f) => [f.path, noteTitle(f)])), [files])

  const open = useCallback((path: string) => navigate({ kind: 'maps', mapId: map.id, path }), [navigate, map.id])
  const close = useCallback(() => navigate({ kind: 'maps', mapId: map.id }), [navigate, map.id])

  const openTarget = useCallback(
    (target: string) => {
      const existing = graph.index.resolve(target)
      if (existing) return open(existing)
      const path = uniquePath(files, pathForTarget(target, map))
      void api.create(path, starterContent(path, target)).then(() => open(path))
    },
    [graph, files, map, api, open],
  )

  const newFile = useCallback(
    async (folder = '') => {
      const path = uniquePath(files, `${folder ? `${folder}/` : ''}untitled.md`)
      await api.create(path, '')
      open(path)
      return path
    },
    [files, api, open],
  )

  const newFolder = useCallback(async () => {
    const taken = new Set(files.map((f) => dirName(f.path).toLowerCase()))
    let folder = 'Untitled'
    for (let n = 2; taken.has(folder.toLowerCase()); n++) folder = `Untitled ${n}`
    await api.create(`${folder}/untitled.md`, '')
    return folder
  }, [files, api])

  const renameFolder = useCallback(
    async (from: string, name: string) => {
      const clean = name.trim().replace(/[\\/:*?"<>|]/g, '-')
      const parent = dirName(from)
      const to = `${parent ? `${parent}/` : ''}${clean}`
      if (!clean || to === from) return
      if (files.some((f) => f.path.toLowerCase().startsWith(`${to.toLowerCase()}/`))) {
        toast({ title: `“${clean}” already exists`, body: 'Pick another name.' })
        return
      }
      const moved = files.filter((f) => f.path.startsWith(`${from}/`))
      for (const file of moved) await api.rename(file.path, to + file.path.slice(from.length))
      const view = useScop.getState().view
      if (view.kind === 'maps' && view.path?.startsWith(`${from}/`)) open(to + view.path.slice(from.length))
    },
    [files, api, open],
  )

  const renameFile = useCallback(
    async (from: string, name: string) => {
      const clean = name.trim().replace(/[\\:*?"<>|]/g, '-')
      if (!clean) return undefined
      const folder = dirName(from)
      const to = `${folder ? `${folder}/` : ''}${/\.mdc?$/i.test(clean) ? clean : `${clean}.md`}`
      if (to === from) return from
      if (files.some((f) => f.path.toLowerCase() === to.toLowerCase() && f.path !== from)) {
        toast({ title: `“${fileName(to)}” already exists`, body: 'Pick another name.' })
        return undefined
      }

      // Keep links pointing at the note, like Obsidian does.
      if (!isSkillFile(from)) {
        const next = stripExtension(fileName(to))
        for (const file of files) {
          const content = retargetLinks(file.content, (target) => graph.index.resolve(target) === from, next)
          if (content !== file.content) api.write(file.path, content)
        }
      }
      await api.rename(from, to)
      const view = useScop.getState().view
      if (view.kind === 'maps' && view.path === from) open(to)
      return to
    },
    [files, graph, api, open],
  )

  const deleteFile = useCallback(
    async (path: string) => {
      const file = files.find((f) => f.path === path)
      if (!file) return
      const view = useScop.getState().view
      if (view.kind === 'maps' && view.path === path) {
        const next = files.find((f) => f.path !== path)
        navigate({ kind: 'maps', mapId: map.id, path: next?.path })
      }
      await api.remove(path)
      toast({
        title: `Deleted ${titles.get(path) ?? fileName(path)}`,
        action: (
          <Button size="sm" variant="secondary" onClick={() => void api.create(file.path, file.content).then(() => open(file.path))}>
            Undo
          </Button>
        ),
      })
    },
    [files, titles, api, navigate, map.id, open],
  )

  const move = useCallback(
    async (drag: Pick<NoteDrag, 'kind' | 'path'>, folder: string) => {
      const plan = planMove(files, drag, folder)
      if ('refused' in plan) {
        if (plan.refused === 'name-taken') toast({ title: `“${fileName(drag.path)}” already exists there`, body: 'Rename one of them first.' })
        return
      }
      for (const [from, to] of plan.moves) await api.rename(from, to)
      const view = useScop.getState().view
      const opened = view.kind === 'maps' && plan.moves.find(([from]) => from === view.path)
      if (opened) open(opened[1])
    },
    [files, api, open],
  )

  const importNotes = useCallback(
    async (dropped: File[], folder: string) => {
      const notes = dropped.filter((file) => isNoteFile(file.name))
      const skipped = dropped.length - notes.length
      let known = files
      let first: string | undefined
      for (const note of notes) {
        const path = importPath(known, folder, note.name)
        const content = await note.text()
        await api.create(path, content)
        known = [...known, { path, content, updatedAt: '' }]
        first ??= path
      }
      if (first) open(first)
      if (notes.length > 1 || skipped) {
        toast({
          title: notes.length ? `Added ${notes.length} note${notes.length === 1 ? '' : 's'}` : 'Nothing to add',
          body: skipped ? `Only Markdown and text files become notes; ${skipped} other file${skipped === 1 ? ' was' : 's were'} left out.` : undefined,
        })
      }
    },
    [files, api, open],
  )

  return { ...api, map, graph, titles, open, close, openTarget, newFile, newFolder, renameFolder, renameFile, deleteFile, move, importNotes }
}

function starterContent(path: string, title: string): string {
  if (isSkillFile(path)) return `---\nname: ${title}\ndescription: \n---\n\n# ${title}\n\n`
  return `# ${title}\n\n`
}

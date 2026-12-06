import type { DelegateToolCall, DelegateToolResult } from '@shared/bridge'
import type { MapFile, MindMap, Project } from '@shared/types'
import { GHOST_PREFIX, buildMapGraph, checkMapHealth, createLinkIndex, describeHealth, describeMatches, isGhostId, noteTitle, readMapFiles, searchNotes, traceNotes } from '@/features/maps'
import { fail, findProject, ok, unknownProject, type ToolContext } from './lookup'
import { checkNotePath, findByName, namesOf } from './validate'

type ArgsOf<T extends DelegateToolCall['tool']> = Extract<DelegateToolCall, { tool: T }>['args']

/** More than this of one note is cut, with a word on where the rest is. */
const MAX_NOTE_CHARS = 24_000
/** Matches across every map of a project. */
const MAX_MATCHES = 12
/** Of those, how many light on the graph. */
const LIT_MATCHES = 4

/** One note in full, with what it links to and what links to it. */
export async function readNoteTool(args: ArgsOf<'read_note'>, ctx: ToolContext): Promise<DelegateToolResult> {
  const found = findMap(args.projectKey, args.mapName, ctx)
  if ('error' in found) return found.error
  const { map } = found
  const files = await readMapFiles(map)
  const file = findNote(files, args.notePath)
  if (!file) return fail(`${map.name} has no note "${args.notePath}". Find it with scop_search_notes, or list the notes with scop_get_state focus "maps".`)

  const graph = buildMapGraph(files, map.kind)
  const titleOf = (path: string) => noteTitle(files.find((f) => f.path === path) ?? { path, content: '' })
  const out = graph.edges.filter((e) => e.source === file.path || e.target === file.path)
  const linksTo = out.filter((e) => e.source === file.path && !isGhostId(e.target) && e.kind === 'link').map((e) => titleOf(e.target))
  const missing = [...new Set(out.filter((e) => isGhostId(e.target)).map((e) => graph.ghosts.get(e.target.slice(GHOST_PREFIX.length)) ?? e.target))]
  const linkedFrom = (graph.backlinks.get(file.path) ?? []).map((b) => titleOf(b.from))
  const named = (graph.mentions.get(file.path) ?? []).map((m) => titleOf(m.from))
  traceNotes(map.id, 'read', [{ path: file.path, title: noteTitle(file) }])
  const content = file.content.length > MAX_NOTE_CHARS ? `${file.content.slice(0, MAX_NOTE_CHARS)}\n\n[cut here: ${file.content.length - MAX_NOTE_CHARS} more characters]` : file.content
  return ok(
    [
      `${map.name} / ${file.path} (“${noteTitle(file)}”)`,
      `Links to: ${linksTo.join(', ') || 'nothing'}${missing.length ? ` · links to notes that don't exist: ${missing.join(', ')}` : ''}`,
      `Linked from: ${linkedFrom.join(', ') || 'nothing'}${named.length ? ` · named without a link in: ${named.join(', ')}` : ''}`,
      '',
      content,
    ].join('\n'),
  )
}

/** Notes that match some words, across the project's maps or one of them. */
export async function searchNotesTool(args: ArgsOf<'search_notes'>, ctx: ToolContext): Promise<DelegateToolResult> {
  const scope = mapsIn(args.projectKey, args.mapName, ctx)
  if ('error' in scope) return scope.error
  const matches = (
    await Promise.all(
      scope.maps.map(async (map) => {
        const files = await readMapFiles(map).catch(() => [] as MapFile[])
        return searchNotes(files, args.query, MAX_MATCHES).map((match) => ({ map: map.name, mapId: map.id, match }))
      }),
    )
  )
    .flat()
    .sort((a, b) => b.match.score - a.match.score)
    .slice(0, MAX_MATCHES)
  // The best few light on their map's graph, one after another, as if the Delegate looked at each.
  for (const mapId of new Set(matches.map((m) => m.mapId))) {
    traceNotes(mapId, 'read', matches.filter((m) => m.mapId === mapId).slice(0, LIT_MATCHES).map(({ match }) => ({ path: match.path, title: match.title })))
  }
  return ok(describeMatches(matches, args.query))
}

/** Gaps, orphans and duplicates of a map, or of every map in the project. */
export async function checkMapTool(args: ArgsOf<'check_map'>, ctx: ToolContext): Promise<DelegateToolResult> {
  const scope = mapsIn(args.projectKey, args.mapName, ctx)
  if ('error' in scope) return scope.error
  const reports = await Promise.all(
    scope.maps.map(async (map) => {
      try {
        return describeHealth(map.name, checkMapHealth(await readMapFiles(map), map.kind))
      } catch (error) {
        return `${map.name}: couldn’t be read (${error instanceof Error ? error.message : String(error)}).`
      }
    }),
  )
  return ok(reports.join('\n\n'))
}

/* ───────── Finding maps and notes ───────── */

export function findMap(projectKey: string | undefined, mapName: string, ctx: ToolContext): { map: MindMap; project: Project } | { error: DelegateToolResult } {
  const project = findProject(projectKey, ctx.projectId)
  if (!project) return { error: unknownProject(projectKey) }
  const map = findByName(project.maps, mapName)
  if (!map) return { error: fail(`${project.name} has no mind map "${mapName}". Maps: ${namesOf(project.maps)}.`) }
  return { map, project }
}

/** One named map, or every map of the project. */
function mapsIn(projectKey: string | undefined, mapName: string | undefined, ctx: ToolContext): { maps: MindMap[] } | { error: DelegateToolResult } {
  if (mapName?.trim()) {
    const found = findMap(projectKey, mapName, ctx)
    return 'error' in found ? found : { maps: [found.map] }
  }
  const project = findProject(projectKey, ctx.projectId)
  if (!project) return { error: unknownProject(projectKey) }
  if (!project.maps.length) return { error: fail(`${project.name} has no mind maps yet. Create one with scop_manage_map.`) }
  return { maps: project.maps }
}

/** By path ("notes/release.md", with or without .md), else by the title links use ("release", a skill's name). */
export function findNote(files: MapFile[], wanted: string): MapFile | undefined {
  const exact = files.find((f) => f.path === wanted.trim())
  if (exact) return exact
  const path = checkNotePath(wanted)
  const byPath = path.ok ? files.find((f) => f.path.toLowerCase() === path.value.toLowerCase()) : undefined
  if (byPath) return byPath
  const resolved = createLinkIndex(files).resolve(wanted)
  return resolved ? files.find((f) => f.path === resolved) : undefined
}

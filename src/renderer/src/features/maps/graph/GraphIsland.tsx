import { useEffect, useMemo, useRef, useState } from 'react'
import { ghostsExpireAt, pendingGhosts } from '@shared/proposals'
import { Focus, GitFork, Minus, Plus, Waypoints } from '@/ds/icons'
import type { ID, MapFile, MindMap } from '@shared/types'
import { IconButton, Island, Segmented } from '@/ds'
import { useScop, useActiveProject } from '@/state/store'
import { entryNote, ghostId, isGhostId, noteTitle, type MapGraph } from '../links'
import { mapGraph, useGraphVersion } from '../mapGraph'
import { describeTrace, onTrace } from '../trace'
import { useProjectFiles } from '../useMapFiles'
import type { MapModel } from '../useMapModel'
import { usePreference } from '../usePreference'
import { GraphCanvas, type GraphCanvasHandle } from './GraphCanvas'
import { GraphSettingsPanel } from './GraphSettingsPanel'
import type { GraphInput, GraphLayout, GraphNodeInput } from './engine'
import { filterGraph, limitGraph } from './filter'
import { withProposed } from './proposed'
import { withDefaults, type GraphScope, type GraphSettings } from './settings'
import './GraphIsland.css'

interface GraphIslandProps {
  model: MapModel
  activePath?: string
}

/** Right island: the map's notes as a tree or an Obsidian-style force graph, local or global. */
export function GraphIsland({ model, activePath }: GraphIslandProps) {
  const project = useActiveProject()
  const navigate = useScop((s) => s.navigate)
  const canvas = useRef<GraphCanvasHandle>(null)
  const [layout, setLayout] = usePreference<GraphLayout>('layout', 'tree')
  const [stored, setSettings] = usePreference<Partial<GraphSettings>>('graph.settings', {})
  const settings = useMemo(() => withDefaults(stored), [stored])
  const [settingsOpen, setSettingsOpen] = useState(false)
  const { scope, filters } = settings

  const mapData = useMemo(() => toGraphInput(model.files, model.graph), [model.files, model.graph])
  const projectData = useProjectGraph(project.maps, model.map.id, scope === 'project')
  const ghosts = useProposedNotes(model)
  const source = useMemo(() => {
    const prefix = scope === 'project' ? (id: string) => scoped(model.map.id, id) : (id: string) => id
    const anchor = ghosts?.from ?? entryNote(model.files)?.path
    return withProposed(scope === 'project' ? projectData : mapData, ghosts, prefix, anchor && prefix(anchor))
  }, [scope, projectData, mapData, ghosts, model.map.id, model.files])
  const activeId = activePath && (scope === 'project' ? scoped(model.map.id, activePath) : activePath)
  const local = scope === 'local' && !!activeId
  const roots = useMemo(() => (local ? [activeId] : source.roots), [local, activeId, source.roots])
  const filtered = useMemo(() => filterGraph(source, filters, local ? activeId : undefined), [source, filters, local, activeId])
  const data = useMemo(() => limitGraph(filtered, [activeId, ...roots]), [filtered, activeId, roots])

  const open = (id: string) => {
    const [mapId, path] = scope === 'project' ? unscope(id) : [model.map.id, id]
    if (isGhostId(path)) {
      const label = data.nodes.find((n) => n.id === id)?.label
      if (mapId === model.map.id && label) model.openTarget(label)
      else navigate({ kind: 'maps', mapId })
      return
    }
    navigate({ kind: 'maps', mapId, path })
  }

  // What the Delegate reads lights on the graph, and what it adds or changes grows in and stays lit for
  // a moment (trace.ts). In the project graph that's any of the project's maps; otherwise this one.
  const [announcement, setAnnouncement] = useState('')
  // Changes that come close together are said together: "The Delegate changed how-we-release and index".
  const recent = useRef<{ titles: string[]; at: number }>({ titles: [], at: 0 })
  const mapIds = useMemo(() => new Set(project.maps.map((m) => m.id)), [project.maps])
  useEffect(
    () =>
      onTrace((event) => {
        const here = scope === 'project' ? mapIds.has(event.mapId) : event.mapId === model.map.id
        if (!here) return
        canvas.current?.signal(event.kind, event.paths.map((path) => (scope === 'project' ? scoped(event.mapId, path) : path)))
        if (event.kind !== 'new') return
        const now = Date.now()
        const titles = now - recent.current.at < ANNOUNCE_GATHER_MS ? [...new Set([...recent.current.titles, ...event.titles])] : event.titles
        recent.current = { titles, at: now }
        setAnnouncement(describeTrace({ kind: 'new', titles }))
      }),
    [scope, mapIds, model.map.id],
  )

  const noteCount = data.nodes.filter((n) => !n.ghost && !n.proposed).length
  const totalNotes = filtered.nodes.filter((n) => !n.ghost && !n.proposed).length

  return (
    <Island as="aside" className="maps-graph">
      <header className="maps-graph__header">
        <Segmented
          id="maps-graph-layout"
          value={layout}
          onChange={setLayout}
          options={[
            { value: 'tree', label: 'Tree', icon: <GitFork /> },
            { value: 'graph', label: 'Graph', icon: <Waypoints /> },
          ]}
        />
        <span className="maps-graph__meta">
          {scopeLabels[scope]} ·{' '}
          {noteCount < totalNotes ? `${noteCount} of ${totalNotes.toLocaleString()} notes` : `${noteCount} note${noteCount === 1 ? '' : 's'}`}
        </span>
      </header>
      <div className="maps-graph__stage">
        <GraphCanvas
          key={scope === 'project' ? 'project' : 'map'}
          ref={canvas}
          data={data}
          layout={layout}
          roots={roots}
          activeId={activeId}
          forces={settings.forces}
          display={settings.display}
          onOpen={open}
        />
        <GraphSettingsPanel
          settings={settings}
          onChange={setSettings}
          open={settingsOpen}
          onOpenChange={setSettingsOpen}
          layout={layout}
          scopeOptions={scopeOptions}
        />
        <div className="maps-graph__controls">
          <IconButton size="sm" label="Zoom out" icon={<Minus />} onClick={() => canvas.current?.zoomBy(1 / 1.3)} />
          <IconButton size="sm" label="Fit to view" icon={<Focus />} onClick={() => canvas.current?.fit()} />
          <IconButton size="sm" label="Zoom in" icon={<Plus />} onClick={() => canvas.current?.zoomBy(1.3)} />
        </div>
        {noteCount === 0 && !ghosts && <div className="maps-graph__empty">Notes and their links appear here.</div>}
        <div className="sr-only" aria-live="polite">
          {announcement}
        </div>
      </div>
    </Island>
  )
}

/**
 * The notes the Delegate proposes for this map and hasn't written (shared/proposals.ts): every note of
 * its latest unanswered proposal, or the ones picked with Add branch for a moment while it writes them.
 */
function useProposedNotes(model: MapModel) {
  const messages = useScop((s) => s.delegate)
  const [now, setNow] = useState(() => Date.now())
  const expires = useMemo(() => ghostsExpireAt(messages, model.map.id), [messages, model.map.id])
  useEffect(() => {
    if (expires === undefined) return
    const timer = setTimeout(() => setNow(Date.now()), Math.max(0, expires - Date.now()) + 50)
    return () => clearTimeout(timer)
  }, [expires])
  return useMemo(() => {
    const paths = new Set(model.files.map((f) => f.path.toLowerCase()))
    return pendingGhosts(messages, model.map.id, (path) => paths.has(path.toLowerCase()), Math.max(now, Date.now()))
  }, [messages, model.map.id, model.files, now])
}

const ANNOUNCE_GATHER_MS = 2000

const scopeLabels: Record<GraphScope, string> = { local: 'Local', map: 'This map', project: 'Project' }
const scopeOptions = (Object.keys(scopeLabels) as GraphScope[]).map((value) => ({ value, label: scopeLabels[value] }))

interface ScopedInput extends GraphInput {
  /** Entry notes, where the tree layout starts. */
  roots: string[]
}

function toGraphInput(files: MapFile[], graph: MapGraph, prefix = (id: string) => id, muted = false): ScopedInput {
  const nodes: GraphNodeInput[] = files.map((f) => ({ id: prefix(f.path), label: noteTitle(f), muted }))
  for (const [key, label] of graph.ghosts) nodes.push({ id: prefix(ghostId(key)), label, ghost: true, muted })
  const links = graph.edges.map((e) => ({ source: prefix(e.source), target: prefix(e.target), kind: e.kind }))
  const entry = entryNote(files)
  return { nodes, links, roots: entry ? [prefix(entry.path)] : [] }
}

const SEP = '\u0001'
const scoped = (mapId: ID, id: string) => `${mapId}${SEP}${id}`
const unscope = (id: string): [ID, string] => {
  const at = id.indexOf(SEP)
  return [id.slice(0, at), id.slice(at + 1)]
}

const EMPTY_INPUT: ScopedInput = { nodes: [], links: [], roots: [] }
const NO_MAPS: MindMap[] = []

/** Every map's graph side by side, the current map first; notes of other maps are drawn quieter. */
function useProjectGraph(maps: MindMap[], currentMapId: ID, enabled: boolean): ScopedInput {
  const filesByMap = useProjectFiles(enabled ? maps : NO_MAPS)
  const ready = useGraphVersion()
  return useMemo(() => {
    if (!enabled) return EMPTY_INPUT
    const ordered = [...maps].sort((a, b) => Number(b.id === currentMapId) - Number(a.id === currentMapId))
    const parts = ordered.map((map) => {
      const files = filesByMap[map.id] ?? []
      return toGraphInput(files, mapGraph(map.id, files, map.kind), (id) => scoped(map.id, id), map.id !== currentMapId)
    })
    return { nodes: parts.flatMap((p) => p.nodes), links: parts.flatMap((p) => p.links), roots: parts.flatMap((p) => p.roots) }
  }, [enabled, maps, filesByMap, currentMapId, ready])
}

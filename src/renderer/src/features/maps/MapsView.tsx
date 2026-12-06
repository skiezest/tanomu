import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Group, Panel } from 'react-resizable-panels'
import type { ID, MindMap } from '@shared/types'
import { Waypoints } from '@/ds/icons'
import { EmptyState, Island, PANE_ROOM, Peek, Splitter, chordFromEvent, useNarrowPane } from '@/ds'
import { useActiveProject, useScop } from '@/state/store'
import { SIDEBAR_MAX, SIDEBAR_MIN } from '@/state/sidebarLayout'
import { AddSkillsMapDialog } from './dialogs/AddSkillsMapDialog'
import { DeleteMapDialog } from './dialogs/DeleteMapDialog'
import { NewMapDialog } from './dialogs/NewMapDialog'
import { MapEditor } from './editor/MapEditor'
import { useNoteTabs } from './editor/useNoteTabs'
import { GraphIsland } from './graph/GraphIsland'
import { GRAPH_PANE, setGraphOpen, useGraphChoice } from './graph/graphPane'
import { entryNote } from './links'
import { MapsSidebar } from './sidebar/MapsSidebar'
import { useCollapsibleSidebar } from './sidebar/useCollapsibleSidebar'
import { MAPS_SIDEBAR_PANE } from './sidebar/toggleMapsSidebar'
import { useMapModel, type MapModel } from './useMapModel'
import { EvalView } from '@/features/evals/EvalView'
import './MapsView.css'

interface MapsViewProps {
  mapId?: ID
  path?: string
  allMaps?: boolean
  /** An eval of the maps to show instead of a map (features/evals). */
  evalId?: ID
}

/**
 * The mind maps area: one sidebar (the only one in the window) that lists every map or the open map's Graph and
 * notes, then the open note and its graph. There's no page of maps: Maps opens the map you were on, or the first.
 */
export function MapsView({ mapId, path, allMaps = false, evalId }: MapsViewProps) {
  const project = useActiveProject()
  // A map that's gone (deleted, or a view from before) falls back to the first, like opening Maps does.
  const named = project.maps.find((m) => m.id === mapId)
  const map = named ?? project.maps[0]
  const [dialog, setDialog] = useState<'new' | 'skills'>()
  const [deleting, setDeleting] = useState<MindMap>()

  const actions = { onNewMap: () => setDialog('new'), onAddSkills: () => setDialog('skills'), onDelete: setDeleting }
  // An eval sits beside the maps: the sidebar lists them all, with the eval picked.
  const evaluation = evalId ? project.evals?.find((e) => e.id === evalId) : undefined

  return (
    <>
      {evaluation ? (
        <MapsLayout sidebar={() => <MapsSidebar allMaps evalId={evaluation.id} {...actions} />}>
          <EvalView key={evaluation.id} projectId={project.id} evaluation={evaluation} />
        </MapsLayout>
      ) : map ? (
        <OpenMap map={map} path={named ? path : undefined} allMaps={allMaps} actions={actions} />
      ) : (
        <MapsLayout sidebar={() => <MapsSidebar allMaps {...actions} />}>
          <NoMaps />
        </MapsLayout>
      )}
      <NewMapDialog open={dialog === 'new'} onClose={() => setDialog(undefined)} projectId={project.id} />
      <AddSkillsMapDialog open={dialog === 'skills'} onClose={() => setDialog(undefined)} projectId={project.id} />
      <DeleteMapDialog map={deleting} onClose={() => setDeleting(undefined)} />
    </>
  )
}

type SidebarActions = Pick<Parameters<typeof MapsSidebar>[0], 'onNewMap' | 'onAddSkills' | 'onDelete'>

/** A map is open: its model feeds the sidebar's notes and the note and graph beside it. */
function OpenMap({ map, path, allMaps, actions }: { map: MindMap; path?: string; allMaps: boolean; actions: SidebarActions }) {
  const model = useMapModel(map)
  return (
    <MapsLayout mapId={map.id} path={path} sidebar={() => <MapsSidebar model={model} path={path} allMaps={allMaps} {...actions} />}>
      <MapWorkspace key={map.id} model={model} path={path} />
    </MapsLayout>
  )
}

interface MapsLayoutProps {
  mapId?: ID
  path?: string
  /** Drawn beside the map, or over it while the maps are too narrow for both. */
  sidebar: () => ReactNode
  children: ReactNode
}

/** The sidebar, collapsible and resizable, beside the content; too narrow, it opens over the content from ⌘\. */
function MapsLayout({ mapId, path, sidebar: renderSidebar, children }: MapsLayoutProps) {
  const sidebar = useCollapsibleSidebar(mapId, path)
  return (
    <div ref={sidebar.rootRef} className="maps-view" data-sidebar={sidebar.open ? 'open' : 'collapsed'} data-parked={sidebar.parked || undefined}>
      <Group orientation="horizontal" className="maps-view__layout" id="maps-layout">
        <Panel
          id="maps-sidebar"
          panelRef={sidebar.panelRef}
          defaultSize={sidebar.initialSize}
          minSize={SIDEBAR_MIN}
          maxSize={SIDEBAR_MAX}
          collapsible
          collapsedSize={0}
          groupResizeBehavior="preserve-pixel-size"
          onResize={sidebar.onResize}
          // Out of view (closed, collapsed for a narrow window, or waiting at the edge): out of reach of Tab and VoiceOver too.
          inert={!sidebar.open || undefined}
          className="maps-view__sidebar"
        >
          {renderSidebar()}
        </Panel>
        <Splitter disabled={sidebar.narrow} />
        <Panel id="maps-content" minSize={420} className="maps-view__content">
          {children}
        </Panel>
      </Group>
      {sidebar.mode === 'peek' && (
        <Peek id={MAPS_SIDEBAR_PANE} side="left" label="Mind maps" className="maps-view__sidebar-peek">
          {renderSidebar()}
        </Peek>
      )}
    </div>
  )
}

function NoMaps() {
  return (
    <Island as="main" className="maps-view__empty">
      <EmptyState icon={<Waypoints />} title="No mind maps yet">
        Mind maps are linked markdown notes your agents read as context. Start one from the sidebar, or show a repo’s existing skills.
      </EmptyState>
    </Island>
  )
}

function MapWorkspace({ model, path }: { model: MapModel; path?: string }) {
  const tabs = useNoteTabs(model, path)
  const graphOpen = useGraphChoice((s) => s.open)
  const view = useRef<HTMLDivElement>(null)
  // Narrow, the graph steps aside and opens over the note (View › Graph, ⌘⇧G).
  const graph = useNarrowPane(GRAPH_PANE, view, PANE_ROOM.mapGraph, graphOpen)

  // A map opened without a note settles on its entry note, in place: Back doesn't stop at the map with nothing open.
  const opened = useRef(!!path)
  useEffect(() => {
    if (opened.current || model.status !== 'ready') return
    opened.current = true
    const entry = entryNote(model.files)
    const current = useScop.getState().view
    if (entry && current.kind === 'maps') useScop.getState().navigate({ ...current, mapId: model.map.id, path: entry.path }, { replace: true })
  }, [model.status, model.files, model.map.id])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return
      if (chordFromEvent(event) === 'mod+w' && path) {
        event.preventDefault()
        tabs.close(path)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [tabs, path])

  const graphIsland = <GraphIsland model={model} activePath={path} />

  return (
    <div ref={view} className="maps-view__workspace">
      <Group orientation="horizontal" className="maps-view__panels">
        <Panel id="maps-editor" minSize={320}>
          <MapEditor model={model} path={path} tabs={tabs} />
        </Panel>
        {graph.mode === 'split' && (
          <>
            <Splitter />
            <Panel
              id="maps-graph"
              defaultSize="44%"
              minSize={240}
              collapsible
              onResize={(size) => size.inPixels === 0 && setGraphOpen(false)}
            >
              {graphIsland}
            </Panel>
          </>
        )}
      </Group>
      {graph.mode === 'peek' && (
        <Peek id={GRAPH_PANE} label="Graph" className="maps-view__peek maps-view__peek--graph">
          {graphIsland}
        </Peek>
      )}
    </div>
  )
}

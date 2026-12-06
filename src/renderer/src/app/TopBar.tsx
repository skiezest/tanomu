import { IconButton, Segmented, Tooltip, usePanes } from '@/ds'
import { Kanban, Network, PanelLeft, PanelRight, Search } from '@/ds/icons'
import { useScop } from '@/state/store'
import { parkedEnd, useStrip } from '@/state/strip'
import { useGuideSteps } from '@/features/guide'
import { GRAPH_PANE, MAPS_SIDEBAR_PANE, toggleGraph, toggleMapsSidebar, useGraphShowing } from '@/features/maps'
import { HistoryButtons } from './HistoryButtons'
import { ProjectSwitcher } from './ProjectSwitcher'
import { bindingFor, commands } from './commands'
import { sectionOf } from './sections'
import { BOARD_ENABLED } from '@shared/product'
import './TopBar.css'

const shortcut = (id: string) => {
  const command = commands.find((c) => c.id === id)
  return command && bindingFor(command)
}

/**
 * The window's toolbar, like a Mac app's unified title bar: after the traffic lights, Back and Forward, the project
 * (its menu also holds Settings and the machine agents run on), then the switch between Board and Maps and the maps
 * sidebar's button. On the right, getting started until it's hidden, search, where a Mac app keeps it (also ⌘K), and
 * the graph's button at the far edge, as a Mac app's inspector button sits. Its empty space drags the window. The
 * Agents view is G A, Go › Agents and a row in the machine dropdown.
 */
export function TopBar() {
  const view = useScop((s) => s.view)
  const navigate = useScop((s) => s.navigate)
  const setUi = useScop((s) => s.setUi)
  useScop((s) => s.settings.keybindings) // the tooltips show the bindings in effect
  const maps = view.kind === 'maps'
  // Any project with a map has one open on Maps (MapsView), and so a graph beside it.
  // An eval open on Maps has no graph.
  const mapOpen = useScop((s) => maps && !view.evalId && (s.projects.find((p) => p.id === s.activeProjectId)?.maps.length ?? 0) > 0)

  return (
    <header className="topbar drag">
      <div className="topbar__lead">
        <HistoryButtons />
        <div className="topbar__context">
          <ProjectSwitcher />
        </div>
        {/* A switch with one side is no switch: while the board is off (shared/product), Tanomu is the maps. */}
        {BOARD_ENABLED && (
          <Segmented
            id="workspace-section"
            label="Sections"
            value={sectionOf(view)}
            onChange={(section) => navigate({ kind: section })}
            options={[
              // No total of tasks here: a count in the bar should ask for something, and this one says nothing to act on.
              { value: 'board', label: 'Board', icon: <Kanban />, tooltip: 'Board', shortcut: shortcut('go.board') },
              { value: 'maps', label: 'Maps', icon: <Network />, tooltip: 'Mind maps', shortcut: shortcut('go.maps') },
            ]}
          />
        )}
        {/* After the switch, so it comes and goes with Maps without moving anything before it. */}
        {maps && <SidebarToggle />}
      </div>
      <div className="topbar__trail">
        <GuideButton />
        <Tooltip label="Search and commands" shortcut={shortcut('palette.open')}>
          <IconButton className="no-drag" size="sm" label="Search" icon={<Search />} onClick={() => setUi({ paletteOpen: true })} />
        </Tooltip>
        {mapOpen && <GraphToggle />}
      </div>
    </header>
  )
}

/** Mind maps keep a sidebar; this shows or hides it. */
function SidebarToggle() {
  const chosen = useScop((s) => s.sidebarOpen)
  // Narrow maps keep it behind this button: then it says whether the sidebar is open over the map.
  const narrowOpen = usePanes((s) => (s.narrow[MAPS_SIDEBAR_PANE] ? s.peek === MAPS_SIDEBAR_PANE : chosen))
  // Waiting at the left edge while the Delegate has the room (state/strip.ts) counts as out of view.
  const open = !useStrip((s) => parkedEnd(s) === 'sidebar') && narrowOpen
  const label = open ? 'Hide sidebar' : 'Show sidebar'
  return (
    <Tooltip label={label} shortcut={shortcut('sidebar.toggle')}>
      <IconButton className="topbar__sidebar no-drag" size="sm" label={label} icon={<PanelLeft />} data-peek-toggle={MAPS_SIDEBAR_PANE} onClick={toggleMapsSidebar} />
    </Tooltip>
  )
}

/** The open map's graph, on the right as the sidebar's button is on the left: shows or hides it (⌘⇧G). */
function GraphToggle() {
  const open = useGraphShowing()
  const label = open ? 'Hide graph' : 'Show graph'
  return (
    <Tooltip label={label} shortcut={shortcut('maps.graph')}>
      <IconButton className="topbar__graph no-drag" size="sm" label={label} icon={<PanelRight />} active={open} data-peek-toggle={GRAPH_PANE} onClick={toggleGraph} />
    </Tooltip>
  )
}

/** The getting-started guide, until it's hidden: a progress ring and how far along you are. */
function GuideButton() {
  // The guide hands off a first task with the Delegate, so it leaves with the board (shared/product).
  const dismissed = useScop((s) => s.settings.guide?.dismissed) || !BOARD_ENABLED
  const current = useScop((s) => s.view.kind === 'guide')
  const steps = useGuideSteps()
  if (dismissed) return null
  const done = steps.filter((s) => s.done).length
  return (
    <Tooltip label="Getting started" shortcut={shortcut('go.guide')}>
      <button className="topbar__guide no-drag" aria-current={current} aria-label={`Getting started, ${done} of ${steps.length} done`} onClick={() => useScop.getState().navigate({ kind: 'guide' })}>
        <ProgressRing value={done / steps.length} />
        <span>Getting started</span>
        <span className="topbar__guide-count">
          {done}/{steps.length}
        </span>
      </button>
    </Tooltip>
  )
}

function ProgressRing({ value }: { value: number }) {
  const r = 5.25
  const c = 2 * Math.PI * r
  return (
    <svg className="topbar__ring" viewBox="0 0 14 14" aria-hidden>
      <circle cx="7" cy="7" r={r} />
      <circle cx="7" cy="7" r={r} strokeDasharray={c} strokeDashoffset={c * (1 - value)} transform="rotate(-90 7 7)" />
    </svg>
  )
}

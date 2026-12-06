import { useEffect, useRef, useState, type ReactNode } from 'react'
import { motion, useReducedMotion } from 'motion/react'
import type { ID, MindMap } from '@shared/types'
import { ChevronLeft, ChevronRight, MoreHorizontal, Plus, Sparkles, Trash2 } from '@/ds/icons'
import { Menu, Tooltip, motionPresets, spring } from '@/ds'
import { useActiveProject, useScop } from '@/state/store'
import { useFileDrop } from '@/features/board/useAttachFiles'
import { EvalsSection } from '@/features/evals/EvalsSection'
import { FileTree } from '../files/FileTree'
import { importNotesToMap } from '../importNotes'
import { MapIcon } from '../icons'
import type { MapModel } from '../useMapModel'
import './MapsSidebar.css'

interface MapsSidebarProps {
  /** The open map and its model; none while the project has no maps. */
  model?: MapModel
  path?: string
  /** The sidebar lists every map rather than the open one's notes. */
  allMaps: boolean
  /** The open eval, which the list shows picked. */
  evalId?: ID
  onNewMap: () => void
  onAddSkills: () => void
  onDelete: (map: MindMap) => void
}

/**
 * The mind maps' one sidebar, in two levels like a Mac app's drill-down: every map (pick one, make one, add a
 * codebase's skills), and the open map (its notes and folders). Going in and out are steps in
 * the maps' Back / Forward history, so the top bar's arrows, ⌘[ / ⌘] and Go › Back undo them.
 */
export function MapsSidebar({ model, path, allMaps, evalId, onNewMap, onAddSkills, onDelete }: MapsSidebarProps) {
  const level = !model || allMaps ? 'maps' : `map:${model.map.id}`
  const still = useReducedMotion() ?? false
  // A level in comes from the right, back out from the left; the level the sidebar opens on doesn't animate.
  const previous = useRef<string>(undefined)
  const direction: 1 | -1 = level === 'maps' ? -1 : 1
  const animate = previous.current !== undefined && previous.current !== level
  useEffect(() => {
    previous.current = level
  }, [level])

  return (
    <nav className="sidebar maps-sidebar" aria-label="Mind maps">
      <motion.div
        key={level}
        className="maps-sidebar__level"
        custom={{ direction, still }}
        variants={motionPresets.drill}
        initial={animate ? 'hidden' : false}
        animate="visible"
      >
        {model && !allMaps ? (
          <MapLevel model={model} path={path} />
        ) : (
          <MapsList currentId={evalId ? undefined : model?.map.id} evalId={evalId} path={path} onNewMap={onNewMap} onAddSkills={onAddSkills} onDelete={onDelete} />
        )}
      </motion.div>
    </nav>
  )
}

interface MapsListProps {
  currentId?: string
  evalId?: ID
  path?: string
  onNewMap: () => void
  onAddSkills: () => void
  onDelete: (map: MindMap) => void
}

/** The first level: the project's maps, a new one, a codebase's skills; then the evals that compare setups of them. */
function MapsList({ currentId, evalId, path, onNewMap, onAddSkills, onDelete }: MapsListProps) {
  const project = useActiveProject()
  const navigate = useScop((s) => s.navigate)

  return (
    <div className="sidebar__scroll">
      <div className="sidebar__section">
        <div className="sidebar__heading">Mind maps</div>
        {project.maps.map((map) => (
          <MapRow
            key={map.id}
            map={map}
            current={map.id === currentId}
            // The open map goes back to the note it shows; another opens on its entry note.
            onOpen={() => navigate({ kind: 'maps', mapId: map.id, path: map.id === currentId ? path : undefined })}
            onDelete={() => onDelete(map)}
            // Markdown dropped on a map becomes notes in it. A skills map mirrors a codebase, so it takes none.
            onFiles={
              map.kind === 'skills'
                ? undefined
                : async (files) => {
                    const added = await importNotesToMap(map, files)
                    if (added) navigate({ kind: 'maps', mapId: map.id, path: added })
                  }
            }
          />
        ))}
        <NavItem icon={<Plus />} label="New map" quiet onClick={onNewMap} />
        <NavItem icon={<Sparkles />} label="Add codebase skills" quiet onClick={onAddSkills} />
      </div>
      <EvalsSection projectId={project.id} currentId={evalId} />
    </div>
  )
}

/** The second level: back to every map, then the open map's notes and folders. */
function MapLevel({ model, path }: { model: MapModel; path?: string }) {
  const navigate = useScop((s) => s.navigate)
  const { map } = model
  const back = () => navigate({ kind: 'maps', mapId: map.id, path, allMaps: true })

  return (
    <>
      <Tooltip label="All mind maps" shortcut="mod+up" side="right">
        <button className="maps-sidebar__back" aria-label={`All mind maps. Open: ${map.name}`} onClick={back}>
          <ChevronLeft className="maps-sidebar__back-chevron" />
          <MapIcon map={map} className="maps-sidebar__back-icon" />
          <span className="maps-sidebar__back-label">{map.name}</span>
        </button>
      </Tooltip>
      <FileTree key={map.id} model={model} activePath={path} />
    </>
  )
}

interface MapRowProps {
  map: MindMap
  current: boolean
  onOpen: () => void
  onDelete: () => void
  onFiles?: (files: File[]) => void
}

/** A map in the list: opens it (a level in); right-click or its … button deletes it. */
function MapRow({ map, current, onOpen, onDelete, onFiles }: MapRowProps) {
  const rowRef = useRef<HTMLDivElement>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const drop = useFileDrop((files) => onFiles?.(files), { disabled: !onFiles })

  return (
    <div
      ref={rowRef}
      className="maps-sidebar__row"
      data-menu={menuOpen || undefined}
      onContextMenu={(event) => {
        event.preventDefault()
        setMenuOpen(true)
      }}
    >
      <button className="sidebar__item" aria-current={current} data-file-over={drop.dragging || undefined} onClick={onOpen} {...drop.handlers}>
        {current && <motion.span layoutId="sidebar-selection" className="sidebar__selection" transition={spring.layout} />}
        <span className="sidebar__item-icon">
          <MapIcon map={map} />
        </span>
        <span className="sidebar__item-label">{map.name}</span>
        <ChevronRight className="maps-sidebar__chevron" aria-hidden />
      </button>
      <button className="maps-sidebar__more" aria-label={`${map.name} actions`} tabIndex={-1} onClick={() => setMenuOpen(true)}>
        <MoreHorizontal />
      </button>
      <Menu
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        anchor={rowRef}
        placement="bottom-end"
        items={[{ value: 'delete', label: 'Delete map…', icon: <Trash2 /> }]}
        onSelect={onDelete}
      />
    </div>
  )
}

interface NavItemProps {
  label: string
  icon?: ReactNode
  quiet?: boolean
  onClick: () => void
}

function NavItem({ label, icon, quiet, onClick }: NavItemProps) {
  return (
    <button className="sidebar__item" data-quiet={quiet || undefined} onClick={onClick}>
      {icon && <span className="sidebar__item-icon">{icon}</span>}
      <span className="sidebar__item-label">{label}</span>
    </button>
  )
}

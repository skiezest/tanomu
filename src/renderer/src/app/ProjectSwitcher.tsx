import { useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { ChevronDown, FolderPlus, Plus, Settings } from '@/ds/icons'
import { ContextMenu, Menu, ProjectMark, Shortcut, contextPoint, spring, type ContextMenuPoint } from '@/ds'
import { useActiveProject, useScop } from '@/state/store'
import { attentionOf } from '@/features/board/taskMeta'
import { useDelegateNews } from '@/features/delegate'
import { bridge } from '@/bridge'
import { openFolderAsProject } from './openFolder'
import { bindingFor, commands, projectSwitchBinding } from './commands'
import { MachineMenu, useMachine } from './MachineSwitcher'
import { BOARD_ENABLED } from '@shared/product'
import { MachineRing, setLimitsOpen } from '@/features/limits'
import { projectCounts, projectStatus } from './projectSwitch'
import { projectImageItems, runProjectImageAction, useProjectImageDrop } from './projectImage'
import './ProjectSwitcher.css'

const shortcut = (id: string) => {
  const command = commands.find((c) => c.id === id)
  return command && bindingFor(command)
}

/**
 * The project switcher, in the top bar: every project with who waits on you and its ⌘1–9, the dot for another
 * project's Delegate news, and a new project from scratch or from a folder. Right-click it, or drop a picture on it,
 * for the current project's image. Its menu ends with the machine agents run on (its ring and the tightest plan; the
 * row opens the machine dropdown, which hangs off this button) and Settings. It replaced the project rail down the
 * window's left edge, which took room from the maps (2026-12-03).
 */
export function ProjectSwitcher() {
  const project = useActiveProject()
  const projects = useScop((s) => s.projects)
  const tasks = useScop((s) => s.tasks)
  const setProject = useScop((s) => s.setProject)
  useScop((s) => s.settings.keybindings) // the rows show the bindings in effect
  const anchor = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [menuAt, setMenuAt] = useState<ContextMenuPoint>()
  const drop = useProjectImageDrop(project.id)
  // Other projects whose Delegate said something you haven't seen: a dot here and beside them in the menu.
  const news = useDelegateNews(project.id)
  const counts = useMemo(() => projectCounts(projects, tasks, attentionOf), [projects, tasks])
  // The dot pops in; with reduced motion it just appears.
  const still = useReducedMotion()
  const { current, limit } = useMachine()
  const NEW = '__new__'
  const FOLDER = '__folder__'
  const MACHINE = '__machine__'
  const SETTINGS = '__settings__'
  const machineBinding = shortcut('limits.show')
  const settingsBinding = shortcut('go.settings')
  const desktop = bridge.platform === 'electron'

  const openFolder = async () => {
    const folder = await bridge.files.pickFolder()
    if (folder) await openFolderAsProject(folder)
  }

  return (
    <>
      <button
        ref={anchor}
        className="project-switcher no-drag"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={news.length ? `${project.name}. Another project’s Delegate has news` : `Project: ${project.name}`}
        data-dropping={drop.over || undefined}
        onClick={() => setOpen(true)}
        onContextMenu={(event) => {
          event.preventDefault()
          setMenuAt(contextPoint(event))
        }}
        {...drop.handlers}
      >
        <ProjectMark name={project.name} color={project.color} image={project.image} />
        <span className="truncate">{project.name}</span>
        <AnimatePresence>
          {news.length > 0 && (
            <motion.span
              key="news"
              className="project-switcher__news"
              initial={still ? false : { scale: 0 }}
              animate={{ scale: 1 }}
              exit={still ? undefined : { scale: 0 }}
              transition={spring.pop}
            />
          )}
        </AnimatePresence>
        <ChevronDown />
      </button>
      <Menu
        open={open}
        onClose={() => setOpen(false)}
        anchor={anchor}
        placeholder="Switch project…"
        selected={project.id}
        items={[
          ...projects.map((p, index) => {
            const binding = projectSwitchBinding(index)
            return {
              value: p.id,
              label: p.name,
              icon: <ProjectMark name={p.name} color={p.color} image={p.image} />,
              // What the rail's dot says, with its counts, in words under the name.
              description: projectStatus(counts.get(p.id) ?? { waiting: 0, working: 0 }) || undefined,
              hint:
                news.includes(p.id) || binding ? (
                  <span className="project-switcher__hint">
                    {news.includes(p.id) && <span className="project-switcher__news" aria-label="New from its Delegate" />}
                    {binding && <Shortcut binding={binding} />}
                  </span>
                ) : undefined,
            }
          }),
          ...(desktop ? [{ value: FOLDER, label: 'Open folder as project…', icon: <FolderPlus /> }] : []),
          { value: NEW, label: 'New project…', icon: <Plus /> },
          // The machine agents run on, while there is a board for them (shared/product).
          ...(BOARD_ENABLED
            ? [
                {
                  value: MACHINE,
                  label: current?.name ?? 'No machine',
                  section: 'Runs agents on',
                  icon: <MachineRing status={current?.status} limit={limit} />,
                  description: limit?.label,
                  hint: machineBinding && <Shortcut binding={machineBinding} />,
                },
              ]
            : []),
          { value: SETTINGS, label: 'Settings', icon: <Settings />, divider: true, hint: settingsBinding && <Shortcut binding={settingsBinding} /> },
        ]}
        onSelect={(id) => {
          if (id === NEW) useScop.getState().setUi({ newProjectOpen: true })
          else if (id === FOLDER) void openFolder()
          else if (id === MACHINE) setLimitsOpen(true)
          else if (id === SETTINGS) useScop.getState().navigate({ kind: 'settings' })
          else setProject(id)
        }}
      />
      {/* G P, the low-usage notice and the row above open the machine dropdown here, under the project. */}
      {BOARD_ENABLED && <MachineMenu anchor={anchor} placement="bottom-start" refreshShortcut={shortcut('limits.refresh')} />}
      <ContextMenu at={menuAt} onClose={() => setMenuAt(undefined)} items={projectImageItems(project)} onSelect={(action) => runProjectImageAction(project.id, action)} label={`${project.name} actions`} />
    </>
  )
}

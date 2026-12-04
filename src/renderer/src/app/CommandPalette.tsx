import { Command as Cmdk } from 'cmdk'
import { ArrowRight, FileText, FolderKanban, Network } from '@/ds/icons'
import { Dialog, Shortcut, StatusIcon } from '@/ds'
import { taskKey, useScop } from '@/state/store'
import { BOARD_ENABLED } from '@shared/product'
import { bindingFor, commands, projectSwitchBinding } from './commands'
import { projectPlace } from './projectSwitch'
import './CommandPalette.css'

/** ⌘K: every command, every task (while there is a board) and every map in one fuzzy list. */
export function CommandPalette() {
  const open = useScop((s) => s.paletteOpen)
  const setUi = useScop((s) => s.setUi)
  const close = () => setUi({ paletteOpen: false })

  return (
    <Dialog open={open} onClose={close} label="Command palette">
      <PaletteBody close={close} />
    </Dialog>
  )
}

function PaletteBody({ close }: { close: () => void }) {
  const { projects, tasks, activeProjectId, navigate, setProject } = useScop()
  const project = projects.find((p) => p.id === activeProjectId)!
  const run = (fn: () => void) => () => {
    close()
    fn()
  }
  const groups = [...new Set(commands.map((c) => c.group))]
  // Tasks live on the board, so while it is off (shared/product) the palette doesn't find them.
  const projectTasks = BOARD_ENABLED ? tasks.filter((t) => t.projectId === project.id) : []

  return (
    <Cmdk className="palette" loop>
      <Cmdk.Input autoFocus placeholder="Type a command or search…" />
      <Cmdk.List>
        <Cmdk.Empty>No results</Cmdk.Empty>
        {groups.map((group) => (
          <Cmdk.Group key={group} heading={group}>
            {commands
              .filter((c) => c.group === group && (c.when?.() ?? true) && c.id !== 'palette.open' && projectPlace(c.id) === undefined)
              .map((command) => {
                const binding = bindingFor(command)
                return (
                  <Cmdk.Item key={command.id} value={`${command.title} ${command.id}`} onSelect={run(command.run)}>
                    <ArrowRight />
                    <span className="palette__label">{command.title}</span>
                    {binding && <Shortcut binding={binding} />}
                  </Cmdk.Item>
                )
              })}
            {/* Every other project, with its ⌘1–9 key, under the project commands rather than a second "Projects" heading. */}
            {group === 'Projects' &&
              projects.map((p, index) => {
                if (p.id === project.id) return null
                const binding = projectSwitchBinding(index)
                return (
                  <Cmdk.Item key={p.id} value={`switch to project ${p.name}`} onSelect={run(() => setProject(p.id))}>
                    <FolderKanban />
                    <span className="palette__label">Switch to {p.name}</span>
                    {binding && <Shortcut binding={binding} />}
                  </Cmdk.Item>
                )
              })}
          </Cmdk.Group>
        ))}
        {projectTasks.length > 0 && (
          <Cmdk.Group heading="Tasks">
            {projectTasks.map((task) => {
              const status = project.statuses.find((s) => s.id === task.statusId)
              return (
                <Cmdk.Item key={task.id} value={`${taskKey(project, task)} ${task.title}`} onSelect={run(() => navigate({ kind: 'task', taskId: task.id }))}>
                  {status ? <StatusIcon category={status.category} color={status.color} /> : <FileText />}
                  <span className="palette__label">{task.title || 'Untitled'}</span>
                  <span className="palette__meta mono">{taskKey(project, task)}</span>
                </Cmdk.Item>
              )
            })}
          </Cmdk.Group>
        )}
        <Cmdk.Group heading="Mind maps">
          {project.maps.map((map) => (
            <Cmdk.Item key={map.id} value={`map ${map.name}`} onSelect={run(() => navigate({ kind: 'maps', mapId: map.id }))}>
              <Network />
              <span className="palette__label">{map.name}</span>
              <span className="palette__meta">{map.kind === 'skills' ? 'Codebase skills' : 'Notes'}</span>
            </Cmdk.Item>
          ))}
        </Cmdk.Group>
      </Cmdk.List>
    </Cmdk>
  )
}

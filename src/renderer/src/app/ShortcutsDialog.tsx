import { Dialog, DialogBody, DialogHeader, Shortcut } from '@/ds'
import { useScop } from '@/state/store'
import { bindingFor, commands, type Command } from './commands'
import { projectForCommand, projectPlace } from './projectSwitch'
import './ShortcutsDialog.css'

/** "?": a cheat sheet of every bound command. Rebinding lives in Settings › Shortcuts. */
export function ShortcutsDialog() {
  const open = useScop((s) => s.shortcutsOpen)
  const setUi = useScop((s) => s.setUi)
  const projects = useScop((s) => s.projects)
  useScop((s) => s.settings.keybindings) // re-render when bindings change
  // ⌘1–9 show as one row per project, named after it, once there is more than one to switch between.
  const bound = commands.filter((c) => bindingFor(c) && (projectPlace(c.id) === undefined || (projects.length > 1 && projectForCommand(c.id, projects))))
  const title = (c: Command) => {
    const project = projectForCommand(c.id, projects)
    return project ? `Switch to ${project.name}` : c.title
  }
  const groups = [...new Set(bound.map((c) => c.group))]

  return (
    <Dialog open={open} onClose={() => setUi({ shortcutsOpen: false })} label="Keyboard shortcuts">
      <DialogHeader>Keyboard shortcuts</DialogHeader>
      <DialogBody>
        <div className="shortcuts">
          {groups.map((group) => (
            <Group key={group} title={group} items={bound.filter((c) => c.group === group).map((c) => [title(c), bindingFor(c)!, c.alternate])} />
          ))}
          <Group
            title="Board"
            items={[
              ['Move focus', 'j'],
              ['Open task', 'enter'],
              ['Change status', 's'],
              ['Change priority', 'p'],
              ['Labels', 'l'],
              ['Start agent on focused task', 'a'],
              ['Pick a suggested answer (1–9)', '1'],
            ]}
          />
        </div>
      </DialogBody>
    </Dialog>
  )
}

function Group({ title, items }: { title: string; items: [label: string, binding: string, alternate?: string][] }) {
  return (
    <>
      <div className="shortcuts__group">{title}</div>
      {items.map(([label, binding, alternate]) => (
        <div key={`${label} ${binding}`} className="shortcuts__row">
          {label}
          <span className="shortcuts__keys">
            <Shortcut binding={binding} />
            {alternate && (
              <>
                <span className="shortcuts__or">or</span>
                <Shortcut binding={alternate} />
              </>
            )}
          </span>
        </div>
      ))}
    </>
  )
}

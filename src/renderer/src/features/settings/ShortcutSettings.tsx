import { useEffect, useState } from 'react'
import { RotateCcw } from '@/ds/icons'
import { IconButton, Shortcut, chordFromEvent } from '@/ds'
import { useScop } from '@/state/store'
import { bindingFor, commands, type Command } from '@/app/commands'
import { projectForCommand } from '@/app/projectSwitch'
import { Group, Page } from './SettingsView'
import './ShortcutSettings.css'

/** Click a binding, press the new keys. Backspace clears; Escape cancels. */
export function ShortcutSettings() {
  const keybindings = useScop((s) => s.settings.keybindings)
  const groups = [...new Set(commands.map((c) => c.group))]
  return (
    <Page title="Shortcuts" lede="Everything in Tanomu has a key. Click a shortcut to change it.">
      {groups.map((group) => (
        <Group key={group} title={group}>
          {commands
            .filter((c) => c.group === group)
            .map((command) => (
              <BindingRow key={command.id} command={command} overridden={command.id in keybindings} />
            ))}
        </Group>
      ))}
    </Page>
  )
}

function BindingRow({ command, overridden }: { command: Command; overridden: boolean }) {
  const [recording, setRecording] = useState(false)
  const settings = useScop((s) => s.settings)
  const update = useScop((s) => s.updateSettings)
  // "Switch to project 2" names the project at that place in the rail today.
  const project = useScop((s) => projectForCommand(command.id, s.projects))
  const binding = bindingFor(command)

  const save = (value: string | undefined) => {
    const keybindings = { ...settings.keybindings }
    if (value === undefined) delete keybindings[command.id]
    else keybindings[command.id] = value
    update({ keybindings })
  }

  useEffect(() => {
    if (!recording) return
    const onKeyDown = (event: KeyboardEvent) => {
      event.preventDefault()
      event.stopImmediatePropagation()
      const chord = chordFromEvent(event)
      if (['meta', 'shift', 'alt', 'control'].includes(chord.split('+').pop()!)) return
      if (chord === 'escape') return setRecording(false)
      save(chord === 'backspace' ? '' : chord)
      setRecording(false)
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  })

  return (
    <div className="shortcut-settings__row">
      <span className="shortcut-settings__title">
        {command.title}
        {project && <span className="shortcut-settings__hint">{project.name}</span>}
      </span>
      {overridden && <IconButton size="sm" label="Reset to default" icon={<RotateCcw />} onClick={() => save(undefined)} />}
      <button className="shortcut-settings__binding" data-recording={recording} onClick={() => setRecording(true)}>
        {recording ? 'Press keys…' : binding ? <Shortcut binding={binding} /> : <span className="shortcut-settings__none">None</span>}
      </button>
    </div>
  )
}

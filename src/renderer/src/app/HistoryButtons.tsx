import { ArrowLeft, ArrowRight } from '@/ds/icons'
import { IconButton, Tooltip } from '@/ds'
import { canGo, useScop } from '@/state/store'
import { bindingFor, commands } from './commands'

const shortcut = (id: string) => {
  const command = commands.find((c) => c.id === id)
  return command && bindingFor(command)
}

/**
 * Back and Forward through the views you visited on the page you are on, like a browser's
 * (never into another project or page: see state/history). They sit at the leading edge of
 * the main pane, over whichever view is showing, so Forward is still there after Back.
 */
export function HistoryButtons() {
  const back = useScop((s) => canGo(s, 'back'))
  const forward = useScop((s) => canGo(s, 'forward'))
  useScop((s) => s.settings.keybindings) // the tooltips show the bindings in effect

  return (
    <div className="app__history no-drag">
      <Tooltip label="Back" shortcut={shortcut('go.back')}>
        <IconButton className="no-drag" size="sm" label="Back" icon={<ArrowLeft />} disabled={!back} onClick={() => useScop.getState().goBack()} />
      </Tooltip>
      <Tooltip label="Forward" shortcut={shortcut('go.forward')}>
        <IconButton className="no-drag" size="sm" label="Forward" icon={<ArrowRight />} disabled={!forward} onClick={() => useScop.getState().goForward()} />
      </Tooltip>
    </div>
  )
}

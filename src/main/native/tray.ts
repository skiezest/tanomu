import { Menu, Tray } from 'electron'
import { badgeLabel } from '@shared/native'
import { hasCommand } from '@shared/product'
import { sendCommand, showMainWindow } from '../window'
import type { DelegatePanel } from './delegate-panel'
import { trayIcon } from './tray-icon'

/**
 * Scop's item in the Mac's menu bar: the Delegate's mark, with the number of things waiting
 * on you beside it. A click opens the Delegate in a small panel under it; a right-click (or
 * ⌃-click) gives the few things worth reaching from anywhere.
 */
export function createTray(panel: DelegatePanel) {
  const tray = new Tray(trayIcon())
  tray.setToolTip('Tanomu Delegate')

  const menu = Menu.buildFromTemplate([
    { label: 'Open Tanomu', click: () => void showMainWindow() },
    // Only with the board (shared/product); the Delegate itself is the click.
    ...(hasCommand('task.create') ? [{ label: 'New Task', click: () => void sendCommand({ id: 'task.create' }) }] : []),
    { label: 'Settings…', click: () => void sendCommand({ id: 'go.settings' }) },
    { type: 'separator' },
    { role: 'quit' },
  ])
  const showMenu = () => {
    panel.hide()
    tray.popUpContextMenu(menu)
  }

  tray.on('click', (event, bounds) => (event.ctrlKey ? showMenu() : panel.toggle(bounds)))
  tray.on('right-click', showMenu)

  return {
    /** How many things wait on you, as the Dock badge counts them; nothing when nothing does. */
    setWaiting(waiting: number): void {
      tray.setTitle(badgeLabel(waiting), { fontType: 'monospacedDigit' })
    },
  }
}

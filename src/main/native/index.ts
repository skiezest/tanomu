import { app, BrowserWindow, Menu } from 'electron'
import { badgeLabel, type NativeState } from '@shared/native'
import type { AreaHandlers } from '../ipc-contract'
import { OPEN_FOLDER_CHANNEL } from '../ipc-contract'
import { mainWindow, showMainWindow } from '../window'
import { createDelegatePanel } from './delegate-panel'
import { buildDockMenu, buildMenu, menuLayout, type MenuActions } from './menu'
import { createTray } from './tray'

/**
 * Scop as the Mac sees it outside its window: the menu bar, the Dock icon's menu and
 * badge, its own menu bar item with the Delegate under it, Open Recent, the window's
 * title, and folders handed over by Finder.
 */

// Finder can hand over a folder before the app is ready (it launched Scop to open it), so this listens from the start.
app.on('open-file', (event, path) => {
  event.preventDefault()
  void openFolder(path)
})

/** A folder from File › Open Recent, the Dock icon or `open -a Scop <folder>`: the window opens it as a project. */
async function openFolder(path: string): Promise<void> {
  await app.whenReady()
  const window = await showMainWindow()
  window.webContents.send(OPEN_FOLDER_CHANNEL, path)
}

export function createNativeService(actions: MenuActions) {
  let state: NativeState | undefined
  let menu: ReturnType<typeof buildMenu> | undefined
  /** The layout the menu was built from (see menuLayout), and which window it was built for. */
  let built = ''
  let tray: ReturnType<typeof createTray> | undefined

  const refreshMenu = () => {
    const layout = `${menuLayout(state)}|${BrowserWindow.getFocusedWindow()?.id ?? ''}`
    if (!menu || layout !== built) {
      built = layout
      menu = buildMenu(actions, state)
      return void Menu.setApplicationMenu(menu.menu)
    }
    for (const id of menu.dimmable) {
      const item = menu.menu.getMenuItemById(id)
      const enabled = !menu.inDemo && (state?.commands[id]?.enabled ?? false)
      if (item && item.enabled !== enabled) item.enabled = enabled
      if (item && menu.optional.includes(id) && item.visible !== enabled) item.visible = enabled
    }
  }

  const handlers: AreaHandlers<'native'> = {
    async sync(next) {
      const previous = state
      state = next
      refreshMenu()

      const window = mainWindow()
      if (window && window.getTitle() !== next.title) window.setTitle(next.title)
      // The folder behind the window: what VoiceOver and the title's proxy icon call the window's document.
      if (window && window.getRepresentedFilename() !== (next.folder ?? '')) window.setRepresentedFilename(next.folder ?? '')
      if (next.folder && next.folder !== previous?.folder) app.addRecentDocument(next.folder)
      if (next.waiting !== previous?.waiting && process.platform === 'darwin') {
        app.dock?.setBadge(badgeLabel(next.waiting))
        tray?.setWaiting(next.waiting)
        // Something new waits on you while you are elsewhere: one bounce, as Mail does for new mail.
        if (previous && next.waiting > previous.waiting && !BrowserWindow.getFocusedWindow()) app.dock?.bounce('informational')
      }
    },
  }

  return {
    handlers,
    /** Puts up the menu bar and the Dock menu. Call once the app is ready. */
    install() {
      refreshMenu()
      if (process.platform === 'darwin') {
        app.dock?.setMenu(buildDockMenu())
        tray = createTray(createDelegatePanel())
        if (state) tray.setWaiting(state.waiting)
      }
      // The demo window dims the workspace's commands; coming back to the main window lights them again.
      app.on('browser-window-focus', refreshMenu)
    },
  }
}

import { app, BrowserWindow, dialog, Menu, shell, type MenuItemConstructorOptions } from 'electron'
import type { NativeState } from '@shared/native'
import { hasCommand } from '@shared/product'
import type { UpdateStatus } from '@shared/release'
import { isDemoWindow } from '../demo-window'
import { logsFolder } from '../shipping/log'
import { sendCommand } from '../window'
import { SPEECH, SUBSTITUTIONS } from './context-menu'

export interface MenuActions {
  checkForUpdates(): Promise<UpdateStatus>
  /** Restart to update: waits for running agents to finish first, unless `now`. */
  installUpdate(now?: boolean): Promise<UpdateStatus>
  openDemo(): Promise<void>
  resetDemo(): Promise<void>
}

/**
 * The menu bar, laid out the way the Mac's own apps lay theirs out: Scop, File, Edit, View,
 * Go, Task, Window, Help. Every item of Scop's own is one of the app's commands
 * (src/renderer/src/app/commands.ts): it shows the shortcut the user has bound to it, is
 * dimmed when the command can't run, and choosing it runs the command in the window.
 *
 * `state` is what the app last reported; undefined before it has, when those items are dimmed.
 */
export function buildMenu(actions: MenuActions, state: NativeState | undefined): { menu: Menu; dimmable: string[]; optional: string[]; inDemo: boolean } {
  const mac = process.platform === 'darwin'
  // The demo has its own window with no bridge: the commands here would act on the real workspace behind it.
  const focused = BrowserWindow.getFocusedWindow()
  const inDemo = !!focused && isDemoWindow(focused)

  /** An item that runs one of the app's commands. */
  const item = (id: string, label: string, arg?: string): MenuItemConstructorOptions => ({
    id: arg ? `${id}:${arg}` : id,
    label,
    accelerator: state?.commands[id]?.accelerator,
    enabled: !inDemo,
    click: () => void sendCommand({ id, arg }),
  })
  /** The same, dimmed whenever the command can't run. Those are listed in `dimmable`, so they can follow the app without a rebuild. */
  const dimmable: string[] = []
  const command = (id: string, label: string): MenuItemConstructorOptions => {
    dimmable.push(id)
    return { ...item(id, label), enabled: !inDemo && (state?.commands[id]?.enabled ?? false) }
  }
  /** A dimmable command that only shows while it can run (Restart to Update): an item that's dimmed nearly always would be clutter. */
  const optional: string[] = []
  const whileUsable = (id: string, label: string): MenuItemConstructorOptions => {
    optional.push(id)
    const entry = command(id, label)
    return { ...entry, visible: entry.enabled }
  }
  /** A command that makes sense with no window on screen (it brings the window back), so it is never dimmed for that. */
  const always = item
  const separator: MenuItemConstructorOptions = { type: 'separator' }
  const showing = state?.showing

  const appMenu: MenuItemConstructorOptions = {
    label: app.getName(),
    submenu: [
      { role: 'about' },
      { label: 'Check for Updates…', click: () => void checkForUpdates(actions) },
      whileUsable('update.restart', 'Restart to Update'),
      whileUsable('update.now', 'Restart Now to Update'),
      whileUsable('update.cancel', 'Cancel Restart to Update'),
      command('install.now', 'Restart Now to Finish Installing'),
      always('disk.cleanup', 'Free Up Disk Space…'),
      separator,
      always('go.settings', 'Settings…'),
      always('go.connectors', 'Connectors…'),
      always('connectors.add', 'Add MCP Server…'),
      always('go.localModels', 'Local Models…'),
      command('links.signInNotion', 'Sign in to Notion…'),
      always('go.accounts', 'Claude Accounts…'),
      always('account.add', 'Add Claude Account…'),
      command('account.next', 'Switch Account for New Work'),
      separator,
      { role: 'services' },
      separator,
      { role: 'hide' },
      { role: 'hideOthers' },
      { role: 'unhide' },
      separator,
      { role: 'quit' },
    ],
  }

  const fileMenu: MenuItemConstructorOptions = {
    label: 'File',
    submenu: [
      always('task.create', 'New Task'),
      always('project.new', 'New Project…'),
      always('eval.new', 'New Eval'),
      separator,
      command('eval.run', 'Run Eval'),
      command('eval.stop', 'Stop Eval'),
      separator,
      always('project.openFolder', 'Open Folder…'),
      ...(mac ? [{ role: 'recentDocuments', label: 'Open Recent', submenu: [{ role: 'clearRecentDocuments', label: 'Clear Menu' }] } satisfies MenuItemConstructorOptions] : []),
      always('task.import', 'Import from Claude Code or Codex…'),
      separator,
      command('project.reveal', mac ? 'Show Project in Finder' : 'Show Project Folder'),
      command('project.image', 'Choose Project Image…'),
      command('project.removeImage', 'Remove Project Image'),
      { ...command('project.skipReview', 'Skip Review'), type: 'checkbox', checked: !!state?.skipReview },
      ...(mac && state?.share && !inDemo
        ? [{ role: 'shareMenu', sharingItem: { texts: [state.share.title], urls: [state.share.url] } } satisfies MenuItemConstructorOptions]
        : [{ label: 'Share', enabled: false } satisfies MenuItemConstructorOptions]),
      separator,
      { label: 'Open Demo Workspace', click: () => void actions.openDemo() },
      { label: 'Reset Demo Workspace', click: () => void actions.resetDemo() },
      separator,
      { role: 'close' },
    ],
  }

  // Spelled out rather than role: 'editMenu', which leaves out Spelling and Substitutions. macOS adds
  // Writing Tools, AutoFill, Start Dictation… and Emoji & Symbols itself, because the menu is called Edit.
  const editMenu: MenuItemConstructorOptions = {
    label: 'Edit',
    submenu: [
      { role: 'undo' },
      { role: 'redo' },
      separator,
      { role: 'cut' },
      { role: 'copy' },
      { role: 'paste' },
      { role: 'pasteAndMatchStyle' },
      { role: 'delete' },
      { role: 'selectAll' },
      separator,
      command('delegate.undo', 'Undo the Delegate’s Last Change'),
      separator,
      { label: 'Spelling and Grammar', submenu: [{ role: 'toggleSpellChecker', label: 'Check Spelling While Typing' }] },
      ...(mac ? [SUBSTITUTIONS, SPEECH] : []),
    ],
  }

  const theme = (value: NativeState['theme'], label: string): MenuItemConstructorOptions => ({
    ...item('theme.set', label, value),
    type: 'radio',
    checked: state?.theme === value,
    enabled: !inDemo && !!state,
  })
  const viewMenu: MenuItemConstructorOptions = {
    label: 'View',
    submenu: [
      command('board.layout', showing?.list ? 'Show as Board' : 'Show as List'),
      command('list.foldGroup', 'Fold Group'),
      command('list.openGroups', 'Open All Groups'),
      separator,
      command('sidebar.toggle', showing?.sidebar === false ? 'Show Sidebar' : 'Hide Sidebar'),
      command('delegate.toggle', showing?.delegate ? 'Hide Delegate' : 'Show Delegate'),
      command('delegate.placement', 'Dock or Float Delegate'),
      command('stage.toggle', showing?.stage ? 'Hide Stage' : 'Show Stage'),
      command('task.properties', showing?.properties ? 'Hide Properties' : 'Show Properties'),
      command('maps.graph', showing?.graph ? 'Hide Graph' : 'Show Graph'),
      separator,
      {
        label: 'Video',
        submenu: [
          command('video.play', 'Play/Pause'),
          command('video.back', 'Back 5 Seconds'),
          command('video.forward', 'Forward 5 Seconds'),
          separator,
          command('video.mute', 'Mute/Unmute'),
          command('video.loop', 'Loop'),
          command('video.fullscreen', 'Video Full Screen'),
        ],
      },
      separator,
      always('palette.open', 'Command Palette…'),
      command('limits.show', 'Plan Usage'),
      separator,
      { label: 'Appearance', submenu: [theme('system', 'Match System'), theme('light', 'Light'), theme('dark', 'Dark')] },
      separator,
      { role: 'resetZoom' },
      { role: 'zoomIn' },
      { role: 'zoomOut' },
      separator,
      { role: 'togglefullscreen' },
      separator,
      {
        label: 'Developer',
        // ⌘R would throw away what is on screen at a slip of the hand: a shipped build keeps the items and drops their shortcuts.
        submenu: app.isPackaged
          ? [
              { label: 'Reload', click: (_item, window) => (window as BrowserWindow | undefined)?.webContents.reload() },
              { label: 'Toggle Developer Tools', click: (_item, window) => (window as BrowserWindow | undefined)?.webContents.toggleDevTools() },
            ]
          : [{ role: 'reload' }, { role: 'forceReload' }, { role: 'toggleDevTools' }],
      },
    ],
  }

  const projects = state?.projects ?? []
  const goMenu: MenuItemConstructorOptions = {
    label: 'Go',
    submenu: [
      command('go.back', 'Back'),
      command('go.forward', 'Forward'),
      separator,
      always('go.board', 'Board'),
      always('go.maps', 'Mind Maps'),
      command('maps.all', 'All Mind Maps'),
      always('go.agents', 'Agents'),
      separator,
      command('project.next', 'Next Project'),
      command('project.previous', 'Previous Project'),
      ...(projects.length > 0 ? [separator] : []),
      ...projects.map(
        (project): MenuItemConstructorOptions => ({
          ...item('project.switch', project.name, project.id),
          type: 'radio',
          checked: project.id === state?.activeProjectId,
        }),
      ),
    ],
  }

  const taskMenu: MenuItemConstructorOptions = {
    label: 'Task',
    submenu: [
      command('agent.start', 'Start Agent'),
      command('agent.stop', 'Stop Agent'),
      command('task.effort', 'Choose Model and Effort…'),
      command('fix.run', 'Fix the Problem Shown'),
      command('snippet.focus', 'Answer the Snippet'),
      command('task.account', 'Choose Claude Account…'),
      separator,
      command('queue.sendNow', 'Send Queued Message Now'),
      command('queue.editLast', 'Edit Last Queued Message'),
      command('queue.removeLast', 'Remove Last Queued Message'),
      separator,
      command('review.approve', 'Approve'),
      command('review.sendBack', 'Reply to Agent…'),
      command('review.comment', 'Comment on Line'),
      command('review.nextComment', 'Next Review Comment'),
      command('review.prevComment', 'Previous Review Comment'),
      separator,
      command('task.openPr', 'Open Pull Request'),
      command('dictation.toggle', 'Dictate Message'),
      separator,
      command('stage.control', 'Take Over or Hand Back the Stage'),
    ],
  }

  // role: 'help' gives the menu its search field, which finds any item in any menu by name.
  const helpMenu: MenuItemConstructorOptions = {
    role: 'help',
    submenu: [
      always('go.guide', 'Getting Started'),
      always('shortcuts.open', 'Keyboard Shortcuts'),
      separator,
      { label: 'Show Logs', click: () => void shell.openPath(logsFolder()) },
    ],
  }

  const menu = Menu.buildFromTemplate(withoutMissing([...(mac ? [appMenu] : []), fileMenu, editMenu, viewMenu, goMenu, taskMenu, { role: 'windowMenu' }, helpMenu]))
  return { menu, dimmable, optional, inDemo }
}

/**
 * What the menu's layout depends on: shortcuts, the Show/Hide wording, the project list, the ticks.
 * While this stays the same the menu is kept and only its items are dimmed or lit, which is safe
 * to do under a menu the user has open; replacing the whole menu bar is not.
 */
export function menuLayout(state: NativeState | undefined): string {
  if (!state) return ''
  const accelerators = Object.entries(state.commands).map(([id, { accelerator }]) => [id, accelerator])
  return JSON.stringify([accelerators, state.showing, state.theme, state.projects, state.activeProjectId, state.skipReview, state.share])
}

/** The Dock icon's menu: the things worth starting without finding the window first. macOS lists recent folders above them. */
export function buildDockMenu(): Menu {
  const item = (id: string, label: string): MenuItemConstructorOptions => ({ id, label, click: () => void sendCommand({ id }) })
  return Menu.buildFromTemplate(withoutMissing([item('task.create', 'New Task'), item('delegate.show', 'Talk to the Delegate'), item('project.openFolder', 'Open Folder…')]))
}

/**
 * The menus without the items of commands this build doesn't have (the board's while it is off, shared/product).
 * A menu left with nothing in it goes too, and no separator is left at either end or next to another.
 */
function withoutMissing(items: MenuItemConstructorOptions[]): MenuItemConstructorOptions[] {
  const kept: MenuItemConstructorOptions[] = []
  for (const entry of items) {
    if (entry.id && !hasCommand(entry.id.split(':')[0])) continue
    if (Array.isArray(entry.submenu)) {
      const submenu = withoutMissing(entry.submenu)
      if (!submenu.some((child) => child.type !== 'separator')) continue
      kept.push({ ...entry, submenu })
    } else if (entry.type !== 'separator' || (kept.length > 0 && kept[kept.length - 1].type !== 'separator')) kept.push(entry)
  }
  while (kept.length > 0 && kept[kept.length - 1].type === 'separator') kept.pop()
  return kept
}

/** The menu's check answers in a dialog, since the user asked and is waiting; background checks stay quiet. */
async function checkForUpdates(actions: MenuActions): Promise<void> {
  const { state, version } = await actions.checkForUpdates()
  const name = app.getName()
  const say = (message: string, detail?: string, buttons = ['OK']) => {
    const options: Electron.MessageBoxOptions = { type: 'info', message, detail, buttons, defaultId: 0, cancelId: buttons.length - 1 }
    const window = BrowserWindow.getFocusedWindow()
    return window ? dialog.showMessageBox(window, options) : dialog.showMessageBox(options)
  }
  switch (state.kind) {
    case 'idle':
      return void say(`${name} ${version} is the newest version.`)
    case 'available':
    case 'downloading':
      return void say(`${name} ${state.version} is downloading.`, 'You’ll be asked to restart when it’s ready.')
    case 'ready': {
      // Offers the restart right here instead of sending the user to the window's prompt.
      const { response } = await say(`${name} ${state.version} is ready.`, 'Restart to update now, or it installs the next time you quit. If agents are working, it waits until they finish.', ['Restart to Update', 'Later'])
      if (response === 0) await actions.installUpdate()
      return
    }
    case 'waiting':
      return void say(`${name} restarts for ${state.version} once ${state.agents === 1 ? 'the running agent finishes' : `the ${state.agents} running agents finish`}.`, 'Restart Now to Update in this menu skips the wait; agents pick up again afterwards.')
    case 'error':
      return void say('Couldn’t check for updates.', state.message)
    case 'unavailable':
      return void say('Updates aren’t available for this copy.', state.reason)
    case 'checking':
      return
  }
}

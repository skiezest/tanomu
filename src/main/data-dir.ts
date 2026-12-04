import { app, dialog } from 'electron'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { MOVE_RECORD, moveDataFolder, moveFolderWithLink, type DataMoveResult } from './data-move'

/**
 * Where this copy of Tanomu keeps its workspace, agent ledger and tokens. A development build
 * (`npm run dev`, `npm start`) gets its own "Tanomu Dev" folder: sharing the installed app's would
 * let it resume the installed app's agents and write over its workspace. `--user-data-dir`
 * picks the folder explicitly, for a throwaway test instance.
 *
 * Tanomu was called Scop until SCP-83: on its first launch it moves the Scop folder (or "Scop Dev")
 * to its own name, so the workspace, agents and their worktrees carry over (data-move.ts).
 *
 * Imported first by index.ts, before any module reads the path.
 */
const chosen = app.commandLine.getSwitchValue('user-data-dir')
if (chosen) app.setPath('userData', chosen)
else if (!app.isPackaged) app.setPath('userData', join(app.getPath('appData'), 'Tanomu Dev'))

/** What the first launch after the rename did with the old data folder, for the notice in index.ts. Undefined when there was nothing to do. */
export let movedFromScop: Extract<DataMoveResult, { kind: 'moved' }> | undefined

if (!chosen) {
  const to = app.getPath('userData')
  const from = join(app.getPath('appData'), app.isPackaged ? 'Scop' : 'Scop Dev')
  const result = moveDataFolder({ from, to, claudeProjects: [join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), 'projects')] })
  if (result.kind === 'moved') {
    movedFromScop = result
    if (app.isPackaged) moveFolderWithLink(join(homedir(), 'Library', 'Logs', 'Scop'), app.getPath('logs'))
  } else if (result.kind === 'failed') {
    // Nothing moved: keep working in the old folder this time rather than start empty, and try again next launch.
    app.setPath('userData', from)
  } else if (result.kind === 'busy') {
    // Scop still has the folder open. Opening an empty Tanomu would make a new folder and strand the old one,
    // so this copy uses a throwaway folder only long enough to say so, and quits.
    app.setPath('userData', join(app.getPath('temp'), `tanomu-waiting-${process.pid}`))
    void app.whenReady().then(() => {
      dialog.showMessageBoxSync({
        type: 'info',
        message: 'Quit Scop to open Tanomu',
        detail: 'Scop is now called Tanomu. Scop is still open, so Tanomu can’t bring your board, tasks and agents over yet. Quit Scop, then open Tanomu again.',
        buttons: ['OK'],
      })
      app.exit(0)
    })
  }
}

/*
 * Sign-ins, connector tokens and the Stage browser's cookies are encrypted with a key Electron keeps in the
 * keychain as "<app name> Safe Storage", named after the app when the main script has run, before `ready`
 * (checked: renaming it later doesn't change the key). Data that came from Scop was sealed with "Scop Safe Storage",
 * so for that data Tanomu borrows the old name until `ready` and uses Scop's key; otherwise it would read none of it.
 * macOS asks once whether Tanomu may use that key (the notice in index.ts says why). A new install has its own key.
 */
if (existsSync(join(app.getPath('userData'), MOVE_RECORD))) {
  const name = app.getName()
  // Pin the paths that default to the app's name first, so the borrowed name moves nothing.
  app.setPath('userData', app.getPath('userData'))
  app.setAppLogsPath(join(homedir(), 'Library', 'Logs', name))
  app.setName('Scop')
  void app.whenReady().then(() => app.setName(name))
}

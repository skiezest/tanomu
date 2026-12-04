import { app, crashReporter, dialog, type WebContents } from 'electron'
import { log } from './log'

/*
 * What happens when something breaks. Crash dumps are kept on this Mac only
 * (uploadToServer: false) and errors go to Scop's log; nothing leaves the machine
 * until a crash-reporting service is chosen and the privacy policy says so.
 */
export function installCrashHandling(): void {
  crashReporter.start({ uploadToServer: false })

  process.on('uncaughtException', (error) => log.error('[main] uncaught exception', error))
  process.on('unhandledRejection', (reason) => log.error('[main] unhandled rejection', reason))

  app.on('child-process-gone', (_event, details) => {
    if (details.reason !== 'clean-exit') log.error('[main] child process gone', details)
  })
  app.on('render-process-gone', (_event, contents, details) => {
    log.error('[main] renderer gone', { url: contents.getURL(), ...details })
  })
}

const RELOAD_WINDOW_MS = 60_000

/**
 * Reloads a window whose page crashed or was killed, so a renderer bug costs the user a
 * blink rather than a blank window. Work is safe: the workspace is saved as it changes and
 * agents run in the main process. A second crash within a minute asks instead of looping.
 */
export function recoverFromRendererCrashes(contents: WebContents): void {
  let lastCrash = 0
  contents.on('render-process-gone', (_event, details) => {
    if (details.reason === 'clean-exit' || contents.isDestroyed()) return
    const repeated = Date.now() - lastCrash < RELOAD_WINDOW_MS
    lastCrash = Date.now()
    if (!repeated) {
      contents.reload()
      return
    }
    const choice = dialog.showMessageBoxSync({
      type: 'error',
      message: `${app.getName()} ran into a problem`,
      detail: 'The window stopped responding twice in a row. Your work is saved. Reload to keep going, or quit and send us the logs from Help › Show Logs.',
      buttons: ['Reload', 'Quit'],
      defaultId: 0,
    })
    if (choice === 0) contents.reload()
    else app.quit()
  })
}

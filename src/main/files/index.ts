import { copyFile, readFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { app, BrowserWindow, clipboard, ClipboardItem, dialog, shell } from 'electron'
import { PROJECT_IMAGE_EXTENSIONS, imageMimeOfPath } from '@shared/project-image'
import type { AreaHandlers } from '../ipc-contract'
import { attachmentPath, saveAttachment } from './attachments'
import { inspectFolder } from './folder'

/** The Mac pasteboard's file type, written raw: Finder, Mail and Slack paste it as the file. */
const FILE_URL_FORMAT = 'electron application/osclipboard;format="public.file-url"'

export const filesHandlers: AreaHandlers<'files'> = {
  async pickFolder() {
    const options: Electron.OpenDialogOptions = { properties: ['openDirectory', 'createDirectory'] }
    const window = BrowserWindow.getFocusedWindow()
    const result = window ? await dialog.showOpenDialog(window, options) : await dialog.showOpenDialog(options)
    return result.canceled ? undefined : result.filePaths[0]
  },

  async pickImage() {
    const options: Electron.OpenDialogOptions = {
      properties: ['openFile'],
      filters: [{ name: 'Images', extensions: [...PROJECT_IMAGE_EXTENSIONS] }],
    }
    const window = BrowserWindow.getFocusedWindow()
    const result = window ? await dialog.showOpenDialog(window, options) : await dialog.showOpenDialog(options)
    const path = result.canceled ? undefined : result.filePaths[0]
    const mime = path && imageMimeOfPath(path)
    if (!path || !mime) return undefined
    const bytes = await readFile(path)
    return { name: basename(path), mime, data: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) }
  },

  attach: saveAttachment,

  inspectFolder,

  /** Accepts a filesystem path or an attachment's scop-file:// URL. */
  async reveal(path) {
    shell.showItemInFolder(attachmentPath(path) ?? path)
  },

  /** Only attachments: the renderer can't have Scop copy an arbitrary path somewhere. */
  async saveCopy(url, name) {
    const source = attachmentPath(url)
    if (!source) throw new Error('Not an attachment.')
    const options: Electron.SaveDialogOptions = { defaultPath: join(app.getPath('downloads'), basename(name)) }
    const window = BrowserWindow.getFocusedWindow()
    const result = window ? await dialog.showSaveDialog(window, options) : await dialog.showSaveDialog(options)
    if (result.canceled || !result.filePath) return false
    await copyFile(source, result.filePath)
    return true
  },

  /** As Finder's Copy does: the file itself, so it pastes as a file. */
  async copyFile(url) {
    const source = attachmentPath(url)
    if (!source) throw new Error('Not an attachment.')
    await clipboard.write([new ClipboardItem({ [FILE_URL_FORMAT]: pathToFileURL(source).href })])
  },
}

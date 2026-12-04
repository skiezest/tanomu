import { app, clipboard, Menu, shell, type ContextMenuParams, type MenuItemConstructorOptions, type WebContents } from 'electron'

/**
 * The right-click menu a Mac user expects on text, links and pictures. Electron shows
 * none by default: no spelling suggestions, no Look Up, no Copy on a selection. Where the
 * app draws a menu of its own (a note in the file tree) the page takes the click and this
 * never runs.
 */
export function installContextMenu(contents: WebContents): void {
  contents.on('context-menu', (_event, params) => {
    const template = contextMenuFor(contents, params)
    if (template.length > 0) Menu.buildFromTemplate(template).popup()
  })
}

function contextMenuFor(contents: WebContents, params: ContextMenuParams): MenuItemConstructorOptions[] {
  const sections: MenuItemConstructorOptions[][] = []
  const selection = params.selectionText.trim()
  const can = params.editFlags

  if (params.isEditable && params.misspelledWord) {
    const suggestions = params.dictionarySuggestions.slice(0, 6)
    sections.push([
      ...(suggestions.length > 0
        ? suggestions.map((word): MenuItemConstructorOptions => ({ label: word, click: () => contents.replaceMisspelling(word) }))
        : [{ label: 'No Guesses Found', enabled: false }]),
      { type: 'separator' },
      { label: 'Learn Spelling', click: () => contents.session.addWordToSpellCheckerDictionary(params.misspelledWord) },
    ])
  }

  if (selection && process.platform === 'darwin') {
    sections.push([{ label: `Look Up “${shorten(selection)}”`, click: () => contents.showDefinitionForSelection() }])
  }

  if (/^https?:/.test(params.linkURL)) {
    sections.push([
      { label: 'Open Link', click: () => void shell.openExternal(params.linkURL) },
      { label: 'Copy Link', click: () => clipboard.writeText(params.linkURL) },
    ])
  }

  if (params.mediaType === 'image') {
    sections.push([{ label: 'Copy Image', click: () => contents.copyImageAt(params.x, params.y) }])
  }

  if (params.isEditable) {
    sections.push([
      { role: 'cut', enabled: can.canCut },
      { role: 'copy', enabled: can.canCopy },
      { role: 'paste', enabled: can.canPaste },
      { role: 'pasteAndMatchStyle', enabled: can.canPaste },
      { role: 'selectAll', enabled: can.canSelectAll },
    ])
    sections.push([
      { label: 'Spelling and Grammar', submenu: [{ role: 'toggleSpellChecker', label: 'Check Spelling While Typing' }] },
      ...(process.platform === 'darwin' ? [SUBSTITUTIONS, SPEECH] : []),
    ])
  } else if (selection) {
    sections.push([{ role: 'copy', enabled: can.canCopy }])
    if (process.platform === 'darwin') sections.push([SPEECH])
  }

  // A development build can always inspect what was clicked; a shipped one stays quiet on plain chrome.
  if (!app.isPackaged) sections.push([{ label: 'Inspect Element', click: () => contents.inspectElement(params.x, params.y) }])

  return sections.flatMap((section, index) => (index === 0 ? section : [{ type: 'separator' as const }, ...section]))
}

export const SUBSTITUTIONS: MenuItemConstructorOptions = {
  label: 'Substitutions',
  submenu: [
    { role: 'showSubstitutions' },
    { type: 'separator' },
    { role: 'toggleSmartQuotes' },
    { role: 'toggleSmartDashes' },
    { role: 'toggleTextReplacement' },
  ],
}

export const SPEECH: MenuItemConstructorOptions = {
  label: 'Speech',
  submenu: [{ role: 'startSpeaking' }, { role: 'stopSpeaking' }],
}

/** A long selection would make the menu as wide as the screen. */
function shorten(text: string): string {
  const line = text.replace(/\s+/g, ' ')
  return line.length > 28 ? `${line.slice(0, 27)}…` : line
}

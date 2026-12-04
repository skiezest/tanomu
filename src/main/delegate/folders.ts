import { PICK_FOLDER, type DelegateToolCall } from '@shared/delegate-tools'

/**
 * Folders the Delegate names are checked on this machine before the UI sees the
 * call: "~" is expanded, the path must be an existing directory, and "pick"
 * opens the native folder picker. The UI then only ever gets a real path (or
 * "" to clear one). Pure apart from the injected file system and picker.
 */

export interface FolderDeps {
  home: string
  isDirectory(path: string): Promise<boolean>
  /** Opens the folder picker; undefined when the user cancels. */
  pick(): Promise<string | undefined>
}

export type FolderCheck = { ok: true; call: DelegateToolCall } | { ok: false; text: string }

export function expandHome(path: string, home: string): string {
  const trimmed = path.trim()
  if (trimmed === '~') return home
  return trimmed.startsWith('~/') ? `${home.replace(/\/$/, '')}/${trimmed.slice(2)}` : trimmed
}

/** The call with its folder argument resolved, or why it can't be used. */
export async function resolveFolders(call: DelegateToolCall, deps: FolderDeps): Promise<FolderCheck> {
  if (call.tool !== 'manage_project' && call.tool !== 'manage_map') return { ok: true, call }
  const folder = call.args.folder
  if (folder === undefined || folder.trim() === '') return { ok: true, call }

  let path: string
  if (folder.trim() === PICK_FOLDER) {
    const picked = await deps.pick()
    if (!picked) return { ok: false, text: 'The user closed the folder picker without choosing a folder. Nothing changed.' }
    path = picked
  } else {
    path = expandHome(folder, deps.home)
    if (!path.startsWith('/')) return { ok: false, text: `"${folder}" is not an absolute path. Ask for the full path, or pass "pick" to open the folder picker.` }
    if (!(await deps.isDirectory(path))) return { ok: false, text: `There is no folder at ${path}. Nothing changed.` }
  }
  return { ok: true, call: { ...call, args: { ...call.args, folder: path } } as DelegateToolCall }
}

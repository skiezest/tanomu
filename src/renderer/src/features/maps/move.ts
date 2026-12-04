import type { MapFile } from '@shared/types'
import { dirName, fileName, uniquePath } from './links'

/** What a row dragged out of the file tree carries. */
export const NOTE_DRAG_TYPE = 'application/x-scop-note'

export interface NoteDrag {
  mapId: string
  kind: 'file' | 'folder'
  path: string
}

const join = (folder: string, name: string) => (folder ? `${folder}/${name}` : name)

/** One file rename: from → to. */
export type Move = [from: string, to: string]

export type MovePlan = { moves: Move[] } | { refused: 'same-place' | 'into-itself' | 'name-taken' }

/**
 * The renames that put a file or folder into `folder` ('' is the map's root).
 * Folders exist through their files, so moving one is moving every file under it.
 */
export function planMove(files: MapFile[], drag: Pick<NoteDrag, 'kind' | 'path'>, folder: string): MovePlan {
  if (dirName(drag.path) === folder) return { refused: 'same-place' }
  const to = join(folder, fileName(drag.path))
  const taken = new Set(files.map((f) => f.path.toLowerCase()))

  if (drag.kind === 'file') {
    return taken.has(to.toLowerCase()) ? { refused: 'name-taken' } : { moves: [[drag.path, to]] }
  }
  if (folder === drag.path || folder.startsWith(`${drag.path}/`)) return { refused: 'into-itself' }
  if (files.some((f) => f.path.toLowerCase().startsWith(`${to.toLowerCase()}/`))) return { refused: 'name-taken' }
  return { moves: files.filter((f) => f.path.startsWith(`${drag.path}/`)).map((f) => [f.path, to + f.path.slice(drag.path.length)]) }
}

/** Markdown and plain text become notes; anything else isn't one. */
export const isNoteFile = (name: string) => /\.(md|mdc|markdown|txt)$/i.test(name)

/** Where a file dropped in from Finder lands: in `folder`, as markdown, never over an existing note. */
export function importPath(files: MapFile[], folder: string, name: string): string {
  const clean = name.replace(/[\\/:*?"<>|]/g, '-').replace(/\.(markdown|txt)$/i, '.md')
  return uniquePath(files, join(folder, /\.mdc?$/i.test(clean) ? clean : `${clean}.md`))
}

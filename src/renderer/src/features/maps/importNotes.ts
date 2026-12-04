import type { MindMap } from '@shared/types'
import { toast } from '@/ds'
import { importPath, isNoteFile } from './move'
import { readNote, writeNote } from './useMapFiles'

/**
 * Markdown and text files dropped on a map from outside it (its row in the
 * sidebar) become notes at its root. Returns the first note's path.
 */
export async function importNotesToMap(map: MindMap, dropped: File[]): Promise<string | undefined> {
  const notes = dropped.filter((file) => isNoteFile(file.name))
  const skipped = dropped.length - notes.length
  let first: string | undefined
  for (const note of notes) {
    const wanted = importPath([], '', note.name)
    let path = wanted
    for (let n = 2; (await readNote(map, path)) !== undefined; n++) path = wanted.replace(/\.md$/i, ` ${n}.md`)
    await writeNote(map, path, await note.text())
    first ??= path
  }
  toast({
    title: notes.length ? `Added ${notes.length} note${notes.length === 1 ? '' : 's'} to ${map.name}` : 'Nothing to add',
    body: skipped ? `Only Markdown and text files become notes; ${skipped} other file${skipped === 1 ? ' was' : 's were'} left out.` : undefined,
  })
  return first
}

/** The parts of a DataTransfer a drop is read from; a plain shape so it can be tested. */
export interface DroppedData {
  files: ArrayLike<File>
  items?: ArrayLike<{ kind: string; getAsFile(): File | null; webkitGetAsEntry?: () => { isDirectory: boolean } | null }>
}

/**
 * Splits a drop into real files and folders. Finder hands a folder over as a
 * file with no type and no readable bytes; only its entry says what it is.
 */
export function readDropped(data: DroppedData): { files: File[]; folders: File[] } {
  const items = Array.from(data.items ?? []).filter((item) => item.kind === 'file')
  if (!items.length) return { files: Array.from(data.files), folders: [] }
  const files: File[] = []
  const folders: File[] = []
  for (const item of items) {
    // The entry has to be read before the file: both are gone once the event is over.
    const isFolder = item.webkitGetAsEntry?.()?.isDirectory === true
    const file = item.getAsFile()
    if (file) (isFolder ? folders : files).push(file)
  }
  return { files, folders }
}

import { createElement, useCallback, useEffect, useRef, useState, type DragEvent } from 'react'
import type { Attachment, ID } from '@shared/types'
import { bridge } from '@/bridge'
import { Button, toast } from '@/ds'
import { openFolderAsProject } from '@/app/openFolder'
import { readDropped } from './dropped'

/** Copies files into the project's attachment store. Failures are reported and skipped. */
export function useAttachFiles(projectId: ID) {
  return useCallback((files: Iterable<File>) => attachFiles(projectId, files), [projectId])
}

export async function attachFiles(projectId: ID, files: Iterable<File>): Promise<Attachment[]> {
  const results = await Promise.allSettled(
    Array.from(files).map(async (file) =>
      bridge.files.attach(projectId, { name: file.name, mime: file.type || 'application/octet-stream', data: await file.arrayBuffer() }),
    ),
  )
  const failed = results.filter((r) => r.status === 'rejected')
  if (failed.length) toast({ title: `Couldn’t attach ${failed.length === 1 ? 'a file' : `${failed.length} files`}` })
  return results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []))
}

/** dragover fires every ~50ms while something is held over an element; silence means it left. */
export const DRAG_LEAVE_AFTER_MS = 160

export const hasFiles = (data: DataTransfer | null) => !!data && Array.from(data.types).includes('Files')

/**
 * A drag event belongs to the innermost drop zone under the pointer. Zones mark the
 * event as theirs, so a zone around them (the task page around its composer) stays out of it.
 */
const claimed = new WeakSet<Event>()
export const isClaimed = (event: Event) => claimed.has(event)
export const claim = (event: Event) => void claimed.add(event)

interface FileDropOptions {
  disabled?: boolean
  /** Folders can't be attached; by default the user is told so and offered to open one as a project. */
  onFolders?: (folders: File[]) => void
}

/**
 * Drop zone handlers for files dragged in from Finder. `dragging` drives the drop
 * overlay. Zones nest: the innermost one under the pointer takes the drop.
 */
export function useFileDrop(onFiles: (files: File[]) => void, { disabled, onFolders = explainFolders }: FileDropOptions = {}) {
  const [dragging, setDragging] = useState(false)
  const timer = useRef(0)
  const leave = () => {
    window.clearTimeout(timer.current)
    setDragging(false)
  }
  useEffect(() => () => window.clearTimeout(timer.current), [])

  const mine = (event: DragEvent) => !disabled && hasFiles(event.dataTransfer) && !isClaimed(event.nativeEvent)

  const over = (event: DragEvent) => {
    if (!mine(event)) return
    claim(event.nativeEvent)
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
    setDragging(true)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setDragging(false), DRAG_LEAVE_AFTER_MS)
  }

  const handlers = {
    onDragEnter: over,
    onDragOver: over,
    onDrop: (event: DragEvent) => {
      if (!mine(event)) return
      claim(event.nativeEvent)
      event.preventDefault()
      leave()
      const { files, folders } = readDropped(event.dataTransfer)
      if (files.length) onFiles(files)
      if (folders.length) onFolders(folders)
    },
  }
  return { dragging, handlers }
}

function explainFolders(folders: File[]) {
  const path = bridge.platform === 'electron' ? bridge.files.pathForFile(folders[0]) : undefined
  toast({
    title: 'Folders can’t be attached',
    body: path ? 'Drop the files inside it instead, or open the folder as a project.' : 'Drop the files inside it instead.',
    action: path ? createElement(Button, { size: 'sm', variant: 'secondary', onClick: () => void openFolderAsProject(path) }, 'Open as project') : undefined,
  })
}

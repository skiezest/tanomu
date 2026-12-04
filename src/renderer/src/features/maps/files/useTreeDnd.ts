import { useEffect, useRef, useState, type DragEvent } from 'react'
import { toast } from '@/ds'
import { DRAG_LEAVE_AFTER_MS, claim, hasFiles, isClaimed } from '@/features/board/useAttachFiles'
import { readDropped } from '@/features/board/dropped'
import { dirName } from '../links'
import { NOTE_DRAG_TYPE, planMove, type NoteDrag } from '../move'
import type { TreeNode } from '../tree'
import type { MapModel } from '../useMapModel'

/** A drag's data can't be read until it is dropped, so the row being dragged is remembered here meanwhile. */
let current: NoteDrag | undefined

const EXPAND_AFTER_MS = 600

/**
 * Drag and drop in the file tree, the way Obsidian's explorer does it: drag a note
 * or a folder onto a folder (or the empty space, for the root) to move it, and
 * drop Markdown files from Finder to add them as notes. A dragged note also
 * carries its [[link]] as text, so dropping it into a note or a message links it.
 *
 * Skills maps mirror a codebase, where a skill's place is its meaning: nothing moves there.
 */
export function useTreeDnd(model: MapModel, expand: (folder: string) => void) {
  const movable = model.map.kind !== 'skills'
  /** The folder the drop would land in ('' is the root); undefined when nothing is held over the tree. */
  const [target, setTarget] = useState<string>()
  const [dragging, setDragging] = useState<string>()
  const leaveTimer = useRef(0)
  const expandTimer = useRef(0)
  const hovered = useRef<string>(undefined)

  const clear = () => {
    window.clearTimeout(leaveTimer.current)
    window.clearTimeout(expandTimer.current)
    hovered.current = undefined
    setTarget(undefined)
  }
  useEffect(() => clear, [])

  const ownDrag = () => (current && current.mapId === model.map.id ? current : undefined)
  const folderAt = (event: DragEvent) => (event.target as Element).closest<HTMLElement>('[data-folder]')?.dataset.folder ?? ''

  const onDragOver = (event: DragEvent) => {
    const drag = event.dataTransfer.types.includes(NOTE_DRAG_TYPE) ? ownDrag() : undefined
    if (!movable || isClaimed(event.nativeEvent) || (!drag && !hasFiles(event.dataTransfer))) return
    claim(event.nativeEvent)
    event.preventDefault()
    const folder = folderAt(event)
    const allowed = !drag || 'moves' in planMove(model.files, drag, folder)
    event.dataTransfer.dropEffect = !allowed ? 'none' : drag ? 'move' : 'copy'
    setTarget(allowed ? folder : undefined)
    window.clearTimeout(leaveTimer.current)
    leaveTimer.current = window.setTimeout(clear, DRAG_LEAVE_AFTER_MS)
    // Resting on a folder opens it, so a drop can reach what is inside.
    if (hovered.current !== folder) {
      hovered.current = folder
      window.clearTimeout(expandTimer.current)
      if (folder) expandTimer.current = window.setTimeout(() => expand(folder), EXPAND_AFTER_MS)
    }
  }

  const onDrop = (event: DragEvent) => {
    const drag = event.dataTransfer.types.includes(NOTE_DRAG_TYPE) ? ownDrag() : undefined
    if (!movable || isClaimed(event.nativeEvent) || (!drag && !hasFiles(event.dataTransfer))) return
    claim(event.nativeEvent)
    event.preventDefault()
    const folder = folderAt(event)
    clear()
    if (folder) expand(folder)
    if (drag) return void model.move(drag, folder)
    const { files, folders } = readDropped(event.dataTransfer)
    if (files.length) void model.importNotes(files, folder)
    else if (folders.length) toast({ title: 'Drop the notes, not the folder', body: 'Select the Markdown files inside it and drop those.' })
  }

  /** Props for a row: it can be picked up, and says which folder a drop on it lands in. */
  const row = (node: TreeNode, title: string, renaming: boolean) => ({
    draggable: !renaming,
    'data-folder': node.kind === 'folder' ? node.path : dirName(node.path),
    'data-drop-target': (node.kind === 'folder' && target === node.path) || undefined,
    'data-dragging': dragging === `${node.kind}:${node.path}` || undefined,
    onDragStart: (event: DragEvent) => {
      current = { mapId: model.map.id, kind: node.kind, path: node.path }
      event.dataTransfer.setData(NOTE_DRAG_TYPE, JSON.stringify(current))
      event.dataTransfer.setData('text/plain', node.kind === 'file' ? `[[${title}]]` : title)
      event.dataTransfer.effectAllowed = 'copyMove'
      setDragging(`${node.kind}:${node.path}`)
    },
    onDragEnd: () => {
      current = undefined
      setDragging(undefined)
      clear()
    },
  })

  return { list: { onDragEnter: onDragOver, onDragOver, onDrop, 'data-drop-root': target === '' || undefined }, row }
}

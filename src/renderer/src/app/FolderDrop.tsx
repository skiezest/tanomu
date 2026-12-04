import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { FolderOpen } from '@/ds/icons'
import { bridge } from '@/bridge'
import { DRAG_LEAVE_AFTER_MS, hasFiles } from '@/features/board/useAttachFiles'
import { readDropped } from '@/features/board/dropped'
import { openFolderAsProject } from './openFolder'
import './FolderDrop.css'

/**
 * Drop a folder anywhere on the window (outside a task's own drop zone) to open
 * it as a project; File › Open Folder… (⌘O) does the same from the menu.
 *
 * It is also the window's last word on drags: whatever no drop zone took is
 * refused here, so a stray file or link never replaces the app with itself.
 */
export function FolderDrop() {
  const [over, setOver] = useState(false)

  useEffect(() => bridge.files.onOpenFolder((path) => void openFolderAsProject(path)), [])

  useEffect(() => {
    const folders = bridge.platform === 'electron'
    let timer = 0
    const leave = () => setOver(false)
    // Inner drop zones (a task, a composer, a board column) prevent the default first and keep the drop.
    const onDragOver = (event: DragEvent) => {
      if (event.defaultPrevented) return
      const data = event.dataTransfer
      if (folders && mayBeFolder(data)) {
        event.preventDefault()
        if (data) data.dropEffect = 'copy'
        setOver(true)
        window.clearTimeout(timer)
        timer = window.setTimeout(leave, DRAG_LEAVE_AFTER_MS)
      } else if (hasFiles(data) || !isEditable(event.target)) {
        // Nothing here takes this: say so with the cursor, and never let the window navigate to what was dropped.
        event.preventDefault()
        if (data) data.dropEffect = 'none'
      }
    }
    const onDrop = (event: DragEvent) => {
      window.clearTimeout(timer)
      leave()
      if (event.defaultPrevented) return
      const data = event.dataTransfer
      if (!hasFiles(data)) {
        if (!isEditable(event.target)) event.preventDefault()
        return
      }
      event.preventDefault()
      if (!folders || !data) return
      const { folders: dropped } = readDropped(data)
      const path = dropped[0] && bridge.files.pathForFile(dropped[0])
      if (path) void openFolderAsProject(path)
    }
    window.addEventListener('dragover', onDragOver)
    window.addEventListener('drop', onDrop)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('dragover', onDragOver)
      window.removeEventListener('drop', onDrop)
    }
  }, [])

  return (
    <AnimatePresence>
      {over && (
        <motion.div className="folder-drop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.14 }}>
          <motion.div className="folder-drop__card" initial={{ y: 6, scale: 0.98 }} animate={{ y: 0, scale: 1 }} transition={{ duration: 0.18 }}>
            <FolderOpen size={20} />
            <div className="folder-drop__title">Open as a project</div>
            <div className="folder-drop__body">Agents will work in this folder.</div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

/** Folders arrive as files with no type; anything with a type is a real file meant for an attachment zone. */
function mayBeFolder(data: DataTransfer | null): boolean {
  if (!data || !hasFiles(data)) return false
  const items = Array.from(data.items)
  return items.length > 0 && items.every((item) => item.kind === 'file' && !item.type)
}

/** Text fields take dragged text and links themselves. */
function isEditable(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('input, textarea, [contenteditable="true"], .cm-editor') != null
}

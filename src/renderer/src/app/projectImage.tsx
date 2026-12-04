import { useEffect, useRef, useState, type DragEvent } from 'react'
import type { ID } from '@shared/types'
import { PROJECT_IMAGE_SIZE, isProjectImageType, squareCrop } from '@shared/project-image'
import { bridge } from '@/bridge'
import { Button, dismissToast, toast, type MenuItem } from '@/ds'
import { ImageIcon, Trash2 } from '@/ds/icons'
import { useScop } from '@/state/store'
import { DRAG_LEAVE_AFTER_MS, claim, hasFiles, isClaimed } from '@/features/board/useAttachFiles'

/**
 * Setting, replacing and removing a project's image (Project.image): from its settings, the project switcher's
 * right-click menu, the command palette and the menu bar, or by dropping a picture on the project's tile.
 */

const projectOf = (projectId: ID) => useScop.getState().projects.find((p) => p.id === projectId)

/** Opens the picker (the Mac's open panel on the desktop) and sets what was chosen. */
export async function chooseProjectImage(projectId: ID): Promise<void> {
  const picked = await bridge.files.pickImage().catch(() => undefined)
  if (picked) await setProjectImage(projectId, new Blob([picked.data], { type: picked.mime }))
}

/** Crops a picture to its centred square and makes it the project's image. A replaced image can be brought back. */
export async function setProjectImage(projectId: ID, picture: Blob): Promise<void> {
  const project = projectOf(projectId)
  if (!project) return
  if (!isProjectImageType(picture.type)) return void toast({ title: 'That isn’t an image Tanomu can use', body: 'Choose a PNG, JPEG, WebP, GIF or SVG.' })
  let image: string
  try {
    image = await squareImage(picture)
  } catch {
    return void toast({ title: 'Couldn’t read that image', body: 'Try another file, or save it as a PNG first.' })
  }
  const previous = project.image
  useScop.getState().updateProject(projectId, { image })
  if (previous) undoToast(projectId, `Replaced the image of ${project.name}`, previous)
}

/** Back to the project's letters on its colour, with Undo. */
export function removeProjectImage(projectId: ID): void {
  const project = projectOf(projectId)
  if (!project?.image) return
  useScop.getState().updateProject(projectId, { image: undefined })
  undoToast(projectId, `Removed the image of ${project.name}`, project.image)
}

function undoToast(projectId: ID, title: string, previous: string) {
  const id: string = toast(
    {
      title,
      icon: <ImageIcon size={16} />,
      action: (
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            useScop.getState().updateProject(projectId, { image: previous })
            dismissToast(id)
          }}
        >
          Undo
        </Button>
      ),
    },
    6000,
  )
}

/** Draws the picture's centred square at PROJECT_IMAGE_SIZE and encodes it (WebP where the engine can, else PNG). */
async function squareImage(picture: Blob): Promise<string> {
  const url = URL.createObjectURL(picture)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = PROJECT_IMAGE_SIZE
    const context = canvas.getContext('2d')
    if (!context) throw new Error('No canvas')
    context.imageSmoothingQuality = 'high'
    const { naturalWidth: width, naturalHeight: height } = img
    // An SVG without a size of its own fills the square as it is.
    if (!width || !height) context.drawImage(img, 0, 0, PROJECT_IMAGE_SIZE, PROJECT_IMAGE_SIZE)
    else {
      const { x, y, side } = squareCrop(width, height)
      context.drawImage(img, x, y, side, side, 0, 0, PROJECT_IMAGE_SIZE, PROJECT_IMAGE_SIZE)
    }
    const webp = canvas.toDataURL('image/webp', 0.9)
    return webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/png')
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** A drag carries a picture when one of its files has an image type (Finder fills it in while dragging). */
const carriesImage = (data: DataTransfer | null) => hasFiles(data) && Array.from(data!.items).some((item) => item.kind === 'file' && isProjectImageType(item.type))

/**
 * Drop handlers that make a dragged picture the project's image. `over` lights the target while a picture is held
 * over it. Other drags pass through to the zones around it (a folder still opens as a project).
 */
export function useProjectImageDrop(projectId: ID) {
  const [over, setOver] = useState(false)
  const timer = useRef(0)
  useEffect(() => () => window.clearTimeout(timer.current), [])

  const mine = (event: DragEvent) => carriesImage(event.dataTransfer) && !isClaimed(event.nativeEvent)
  const hover = (event: DragEvent) => {
    if (!mine(event)) return
    claim(event.nativeEvent)
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
    setOver(true)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setOver(false), DRAG_LEAVE_AFTER_MS)
  }

  return {
    over,
    handlers: {
      onDragEnter: hover,
      onDragOver: hover,
      onDrop: (event: DragEvent) => {
        if (!mine(event)) return
        claim(event.nativeEvent)
        event.preventDefault()
        window.clearTimeout(timer.current)
        setOver(false)
        const file = Array.from(event.dataTransfer.files).find((f) => isProjectImageType(f.type))
        if (file) void setProjectImage(projectId, file)
      },
    },
  }
}

export type ProjectImageAction = 'image.choose' | 'image.remove'

/** The image rows of a project's right-click menu (the rail's tiles, the top bar's switcher). */
export function projectImageItems(project: { image?: string }): MenuItem<ProjectImageAction>[] {
  return [
    { value: 'image.choose', label: project.image ? 'Replace image…' : 'Choose image…', icon: <ImageIcon /> },
    ...(project.image ? [{ value: 'image.remove' as const, label: 'Remove image', icon: <Trash2 /> }] : []),
  ]
}

export function runProjectImageAction(projectId: ID, action: ProjectImageAction): void {
  if (action === 'image.choose') void chooseProjectImage(projectId)
  else removeProjectImage(projectId)
}

/** ⌘⌥P chooses the current project's image; with ⇧ it removes it. */
export const PROJECT_IMAGE_BINDING = 'mod+alt+p'
export const REMOVE_PROJECT_IMAGE_BINDING = 'mod+alt+shift+p'

/**
 * A project's image, like a Slack or Linear workspace icon. Whatever the user picks is cropped to a centred
 * square and shrunk to PROJECT_IMAGE_SIZE pixels, then kept on the project as a data URL: the workspace stays
 * plain JSON, a few kilobytes per project, and the image survives restarts and travels with the project.
 */

/** Side of the stored square, in pixels: sharp on the rail's 32-point tile at 3× and on the settings preview. */
export const PROJECT_IMAGE_SIZE = 128

/** What the picker and a drop accept. Browsers decode all of these; HEIC from a Mac's Photos is not among them. */
export const PROJECT_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif', 'image/bmp', 'image/svg+xml'] as const
/** The same as file extensions, for the Mac's open panel. */
export const PROJECT_IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif', 'bmp', 'svg'] as const

/** Past this a stored image isn't one Scop made (128px squares come to a few KB), so it is not shown. */
const MAX_STORED_LENGTH = 256 * 1024

/** The square to cut from a picture of this size: the largest one, centred. */
export function squareCrop(width: number, height: number): { x: number; y: number; side: number } {
  const side = Math.max(0, Math.min(width, height))
  return { x: Math.round((width - side) / 2), y: Math.round((height - side) / 2), side }
}

/** Whether a file of this MIME type can become a project image. */
export function isProjectImageType(type: string): boolean {
  return (PROJECT_IMAGE_TYPES as readonly string[]).includes(type.toLowerCase())
}

/** The extension of a path, when it names an image the picker accepts. */
export function imageMimeOfPath(path: string): string | undefined {
  const extension = path.toLowerCase().split('.').pop() ?? ''
  if (!(PROJECT_IMAGE_EXTENSIONS as readonly string[]).includes(extension)) return undefined
  if (extension === 'jpg') return 'image/jpeg'
  if (extension === 'svg') return 'image/svg+xml'
  return `image/${extension}`
}

/** A stored image Scop can show: a raster data URL of reasonable size. Anything else falls back to the letters. */
export function shownProjectImage(image: string | undefined): string | undefined {
  if (!image || image.length > MAX_STORED_LENGTH) return undefined
  return /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(image) ? image : undefined
}

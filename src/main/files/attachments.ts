import { resultMimeFor } from '@shared/results'
import type { Attachment } from '@shared/types'
import { copyFile, mkdir, stat, writeFile } from 'node:fs/promises'
import { extname, join, relative } from 'node:path'
import { nanoid } from 'nanoid'
import { resolveInside, safeSegment, toPosix, userDataPath } from '../paths'

/**
 * Attachments live in userData/attachments/<folder>/<id>-<name> and reach the
 * renderer as scop-file://attachments/<folder>/<file> URLs (see protocol.ts).
 */
export const ATTACHMENT_SCHEME = 'scop-file'
const URL_HOST = 'attachments'

const IMAGE_MIMES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.heic': 'image/heic',
  '.svg': 'image/svg+xml',
}

function attachmentsRoot(): string {
  return userDataPath('attachments')
}

/**
 * Creates an attachment by letting `produce` write the file at a fresh path.
 * `folder` groups attachments, usually by project id.
 */
export async function createAttachment(
  folder: string,
  name: string,
  kind: Attachment['kind'],
  produce: (path: string) => Promise<unknown>,
  mime = mimeFor(name),
): Promise<Attachment> {
  const id = nanoid(10)
  const dir = join(attachmentsRoot(), safeSegment(folder))
  const path = join(dir, `${id}-${safeSegment(name)}`)
  await mkdir(dir, { recursive: true })
  await produce(path)
  const { size } = await stat(path)
  return { id, name, mime, size, url: attachmentUrl(path), kind, createdAt: new Date().toISOString() }
}

export function saveAttachment(folder: string, file: { name: string; mime: string; data: ArrayBuffer }): Promise<Attachment> {
  const kind = file.mime.startsWith('image/') ? 'image' : 'file'
  return createAttachment(folder, file.name, kind, (path) => writeFile(path, Buffer.from(file.data)), file.mime)
}

export function copyAttachment(folder: string, source: string, kind: Attachment['kind']): Promise<Attachment> {
  const name = source.slice(source.lastIndexOf('/') + 1)
  // Agents attach screenshots by path: anything else (a key, a .env) has no business in the thread.
  if ((kind === 'screenshot' || kind === 'image') && !(extname(name).toLowerCase() in IMAGE_MIMES)) {
    return Promise.reject(new Error(`${name} isn't an image. Attach a PNG, JPEG, GIF, WebP or HEIC file.`))
  }
  return createAttachment(folder, name, kind, (path) => copyFile(source, path))
}

/** An end result the agent made (a recording, a PDF, a CSV…): only the types in shared/results.ts. */
export function copyResult(folder: string, source: string): Promise<Attachment> {
  const name = source.slice(source.lastIndexOf('/') + 1)
  const mime = resultMimeFor(name)
  if (!mime) return Promise.reject(new Error(`${name} can't be attached as a result. Attach an image, a video (MP4, MOV, WebM), a PDF, or a Markdown, text, CSV, JSON or HTML file.`))
  return createAttachment(folder, name, mime.startsWith('image/') ? 'screenshot' : 'file', (path) => copyFile(source, path), mime)
}

function mimeFor(name: string): string {
  return IMAGE_MIMES[extname(name).toLowerCase()] ?? 'application/octet-stream'
}

function attachmentUrl(path: string): string {
  const segments = toPosix(relative(attachmentsRoot(), path)).split('/').map(encodeURIComponent)
  return `${ATTACHMENT_SCHEME}://${URL_HOST}/${segments.join('/')}`
}

/** The file behind a scop-file:// URL, or undefined for any other URL. Throws if it points outside the store. */
export function attachmentPath(url: string): string | undefined {
  const parsed = URL.canParse(url) ? new URL(url) : undefined
  if (parsed?.protocol !== `${ATTACHMENT_SCHEME}:` || parsed.host !== URL_HOST) return undefined
  return resolveInside(attachmentsRoot(), decodeURIComponent(parsed.pathname.slice(1)))
}

import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { basename } from 'node:path'
import { Readable } from 'node:stream'
import { protocol } from 'electron'
import { ATTACHMENT_SCHEME, attachmentPath } from './attachments'
import { replyFor } from './serve'

/** Must run before the app is ready: lets the renderer use scop-file:// in <img>, <video> and fetch. */
export function registerAttachmentScheme(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: ATTACHMENT_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
  ])
}

/**
 * Serves files from the attachment store only, so the renderer can't read arbitrary paths.
 * Answers byte ranges itself (see serve.ts): videos need them to play and seek.
 */
export function serveAttachments(): void {
  protocol.handle(ATTACHMENT_SCHEME, async (request) => {
    let path: string | undefined
    try {
      path = attachmentPath(request.url)
    } catch {
      return new Response('Forbidden', { status: 403 })
    }
    if (!path) return new Response('Not found', { status: 404 })
    const info = await stat(path).catch(() => undefined)
    if (!info?.isFile()) return new Response('Not found', { status: 404 })

    const reply = replyFor(basename(path), info.size, request.headers.get('range'), request.method)
    const body = reply.body ? (Readable.toWeb(createReadStream(path, { start: reply.body.start, end: reply.body.end })) as ReadableStream<Uint8Array>) : null
    return new Response(body, { status: reply.status, headers: reply.headers })
  })
}

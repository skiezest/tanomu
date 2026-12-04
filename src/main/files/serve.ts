import { resultMimeFor } from '@shared/results'

/**
 * How the scop-file:// protocol answers a request, kept pure so it can be
 * tested without Electron. Chromium's media pipeline asks for byte ranges
 * (`Range: bytes=…`) to read a video's index and to seek, and it won't play a
 * large file from a response that ignores them. `net.fetch` on a file:// URL
 * answers every request with the whole file, so videos stayed black (SCP-77).
 */

export interface ByteRange {
  start: number
  /** Inclusive, as in Content-Range. */
  end: number
}

/**
 * The single range a `Range` header asks for, clamped to the file. Undefined
 * when there's no header, it isn't a byte range we understand, or it asks for
 * several ranges: the whole file is then the right answer. 'unsatisfiable'
 * when the range starts past the end (a 416).
 */
export function byteRange(header: string | null | undefined, size: number): ByteRange | 'unsatisfiable' | undefined {
  const match = header?.trim().match(/^bytes=(\d*)-(\d*)$/i)
  if (!match) return undefined
  const [, from, to] = match
  if (!from && !to) return undefined
  if (!from) {
    // A suffix: the last N bytes.
    const length = Number(to)
    if (length === 0 || size === 0) return 'unsatisfiable'
    return { start: Math.max(0, size - length), end: size - 1 }
  }
  const start = Number(from)
  const end = to ? Number(to) : size - 1
  if (to && end < start) return undefined
  if (start >= size) return 'unsatisfiable'
  return { start, end: Math.min(end, size - 1) }
}

const OTHER_MIMES: Record<string, string> = {
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.wav': 'audio/wav',
}

/** The Content-Type an attachment is served with, by its file name. */
export function contentTypeOf(name: string): string {
  const dot = name.lastIndexOf('.')
  const extension = dot === -1 ? '' : name.slice(dot).toLowerCase()
  return resultMimeFor(name) ?? OTHER_MIMES[extension] ?? 'application/octet-stream'
}

export interface Reply {
  status: 200 | 206 | 416
  headers: Record<string, string>
  /** The bytes to send, or undefined for none (a 416, a HEAD, an empty file). */
  body?: ByteRange
}

/** The status, headers and bytes for a request for a file of `size` bytes. */
export function replyFor(name: string, size: number, rangeHeader: string | null | undefined, method = 'GET'): Reply {
  const base = { 'Content-Type': contentTypeOf(name), 'Accept-Ranges': 'bytes', 'X-Content-Type-Options': 'nosniff' }
  const range = byteRange(rangeHeader, size)
  if (range === 'unsatisfiable') return { status: 416, headers: { ...base, 'Content-Range': `bytes */${size}` } }
  const body = range ?? (size > 0 ? { start: 0, end: size - 1 } : undefined)
  const length = body ? body.end - body.start + 1 : 0
  const headers: Record<string, string> = { ...base, 'Content-Length': String(length) }
  if (range) headers['Content-Range'] = `bytes ${range.start}-${range.end}/${size}`
  return { status: range ? 206 : 200, headers, body: method === 'HEAD' ? undefined : body }
}

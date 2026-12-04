/**
 * A task's end result, in whatever form fits the task: screenshots, a screen
 * recording, a document or data file the agent produced, links to what it made
 * elsewhere (a PR, a doc), and the diff when it changed code in its own branch.
 * Agents attach result files with `scop_attach_result`; only these types are
 * accepted, so a key or an .env never ends up in the thread.
 */

export const RESULT_MIMES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.heic': 'image/heic',
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.pdf': 'application/pdf',
  '.md': 'text/markdown',
  '.txt': 'text/plain',
  '.csv': 'text/csv',
  '.json': 'application/json',
  '.html': 'text/html',
}

const extension = (name: string) => {
  const dot = name.lastIndexOf('.')
  return dot === -1 ? '' : name.slice(dot).toLowerCase()
}

/** The MIME type of a file an agent may attach as a result, or undefined when it may not. */
export const resultMimeFor = (name: string): string | undefined => RESULT_MIMES[extension(name)]

export type ResultMedia = 'image' | 'video' | 'file'

export function mediaOf(attachment: { mime: string; name: string }): ResultMedia {
  const mime = attachment.mime === 'application/octet-stream' ? (resultMimeFor(attachment.name) ?? attachment.mime) : attachment.mime
  if (mime.startsWith('image/')) return 'image'
  if (mime.startsWith('video/')) return 'video'
  return 'file'
}

const URL_PATTERN = /https?:\/\/[^\s<>()"'`\]]+[^\s<>()"'`\].,;:!?]/g

/** Links in an agent's report, in order, each once: what it made or touched outside Scop. */
export function linksIn(text: string): string[] {
  return [...new Set(text.match(URL_PATTERN) ?? [])]
}

/** A short label for a link: "PR #1809" for GitHub pull requests, otherwise host and path. */
export function linkLabel(url: string): string {
  const pr = url.match(/github\.com\/[^/]+\/([^/]+)\/pull\/(\d+)/)
  if (pr) return `${pr[1]} PR #${pr[2]}`
  const issue = url.match(/github\.com\/[^/]+\/([^/]+)\/issues\/(\d+)/)
  if (issue) return `${issue[1]} issue #${issue[2]}`
  try {
    const parsed = new URL(url)
    const path = parsed.pathname.replace(/\/$/, '')
    const short = path.length > 32 ? `${path.slice(0, 31)}…` : path
    return `${parsed.host.replace(/^www\./, '')}${short}`
  } catch {
    return url
  }
}

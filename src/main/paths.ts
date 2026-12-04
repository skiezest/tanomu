import { app } from 'electron'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'

/** A path inside the app's per-user data directory. */
export function userDataPath(...segments: string[]): string {
  return join(app.getPath('userData'), ...segments)
}

/**
 * Resolves `relativePath` against `root`, refusing anything that escapes it
 * (`..`, absolute paths). Guards every path that arrives from the renderer.
 */
export function resolveInside(root: string, relativePath: string): string {
  const target = resolve(root, relativePath)
  const rel = relative(root, target)
  if (rel === '' || rel.startsWith('..') || isAbsolute(rel)) {
    throw new Error(`"${relativePath}" is outside ${root}`)
  }
  return target
}

/** Native relative path → "/"-separated, as used in MapFile paths and URLs. */
export function toPosix(path: string): string {
  return path.split(sep).join('/')
}

/** Makes an arbitrary string safe to use as a single file or folder name. */
export function safeSegment(value: string): string {
  return value.replace(/[^\w.-]+/g, '-').replace(/^[.-]+/, '').slice(0, 80) || 'untitled'
}

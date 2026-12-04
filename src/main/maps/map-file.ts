import type { MapFile } from '@shared/types'
import { readFile, stat } from 'node:fs/promises'
import { resolveInside } from '../paths'

/** Reads a file of a map; `path` is "/"-separated and relative to `root`. */
export async function readMapFile(root: string, path: string): Promise<MapFile> {
  const absolute = resolveInside(root, path)
  const [content, info] = await Promise.all([readFile(absolute, 'utf8'), stat(absolute)])
  return { path, content, updatedAt: info.mtime.toISOString() }
}

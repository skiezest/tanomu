import type { MapFile } from '@shared/types'
import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { AreaHandlers } from '../ipc-contract'
import { resolveInside, safeSegment, userDataPath } from '../paths'
import { readMapFile } from './map-file'
import { scanSkills } from './skills'
import { walkFiles } from './walk'

/** Mind maps backed by real folders of markdown files (Obsidian-style vaults). */
export const mapsHandlers: Omit<AreaHandlers<'maps'>, 'processColumns'> = {
  async list(root) {
    const files: MapFile[] = []
    for await (const path of walkFiles(root, () => true)) {
      if (path.endsWith('.md')) files.push(await readMapFile(root, path))
    }
    return files
  },

  async write(root, path, content) {
    const absolute = resolveInside(root, path)
    await mkdir(dirname(absolute), { recursive: true })
    await writeFile(absolute, content, 'utf8')
  },

  async remove(root, path) {
    await rm(resolveInside(root, path))
  },

  async rename(root, from, to) {
    const target = resolveInside(root, to)
    await mkdir(dirname(target), { recursive: true })
    await rename(resolveInside(root, from), target)
  },

  scanSkills,

  async defaultVault(projectId, mapId) {
    const vault = userDataPath('projects', safeSegment(projectId), 'maps', safeSegment(mapId))
    await mkdir(vault, { recursive: true })
    return vault
  },
}

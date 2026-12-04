import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { resolveInside, safeSegment, userDataPath } from '../paths'
import type { RunMap } from './context'

/** Folder for a task's notes that live in the workspace rather than on disk; rewritten on every run. */
export function scratchDirFor(taskId: string): (mapName: string, index: number) => string {
  return (mapName, index) => userDataPath('context', safeSegment(taskId), `${index + 1}-${safeSegment(mapName)}`)
}

/** Writes the notes of maps without a folder of their own, so the agent can open them like any file. */
export async function materializeNotes(taskId: string, maps: readonly RunMap[]): Promise<void> {
  await rm(userDataPath('context', safeSegment(taskId)), { recursive: true, force: true })
  for (const map of maps) {
    if (!map.materialized) continue
    for (const file of map.files) {
      const target = resolveInside(map.dir, file.path)
      await mkdir(dirname(target), { recursive: true })
      await writeFile(target, file.content, 'utf8')
    }
  }
}

/** A note as it is now: from disk for maps with a folder, from what the run was given otherwise. */
export async function readRunNote(map: RunMap, path: string): Promise<string | undefined> {
  const given = map.files.find((f) => f.path === path)?.content
  if (map.materialized) return given
  try {
    return await readFile(resolveInside(map.dir, path), 'utf8')
  } catch {
    return given
  }
}

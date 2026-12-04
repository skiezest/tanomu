import type { FolderInfo } from '@shared/bridge'
import { access, stat } from 'node:fs/promises'
import { basename, join } from 'node:path'

/** Files and folders whose presence makes a folder worth offering as a skills map. */
const SKILL_MARKERS = ['.claude/skills', '.agents/skills', 'CLAUDE.md', 'AGENTS.md']

/** What matters about a folder for opening it as a project, or undefined when it isn't a folder. */
export async function inspectFolder(path: string): Promise<FolderInfo | undefined> {
  const info = await stat(path).catch(() => undefined)
  if (!info?.isDirectory()) return undefined
  const [isRepo, ...markers] = await Promise.all([exists(join(path, '.git')), ...SKILL_MARKERS.map((marker) => exists(join(path, marker)))])
  return { path, name: basename(path), isRepo, hasSkills: markers.some(Boolean) }
}

const exists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  )

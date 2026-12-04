import { useEffect } from 'react'
import type { ID, MindMap } from '@shared/types'
import { bridge } from '@/bridge'
import { useScop } from '@/state/store'
import { fileName } from './links'

const trim = (path: string) => path.replace(/\/+$/, '')
const inflight = new Set<ID>()

/**
 * A project's codebase shows its skills as a mind map without an import step:
 * when the folder has skills or agent instructions, the map is simply there.
 * Returns the map (existing or new), or undefined when the folder has no skills
 * or the user deleted that map before.
 */
export async function ensureSkillsMap(projectId: ID): Promise<MindMap | undefined> {
  const project = useScop.getState().projects.find((p) => p.id === projectId)
  const repo = project?.repoPath && trim(project.repoPath)
  if (!project || !repo || bridge.platform === 'web') return undefined
  const existing = project.maps.find((m) => m.kind === 'skills' && m.rootPath && trim(m.rootPath) === repo)
  if (existing) return existing
  if (project.skillsMapRemoved && trim(project.skillsMapRemoved) === repo) return undefined
  if (inflight.has(projectId)) return undefined

  inflight.add(projectId)
  try {
    const info = await bridge.files.inspectFolder(repo).catch(() => undefined)
    if (!info?.hasSkills) return undefined
    // Re-read: the project may have changed while the folder was inspected.
    const current = useScop.getState().projects.find((p) => p.id === projectId)
    if (!current || !current.repoPath || trim(current.repoPath) !== repo) return undefined
    const raced = current.maps.find((m) => m.kind === 'skills' && m.rootPath && trim(m.rootPath) === repo)
    return raced ?? useScop.getState().addMap(projectId, { name: `${fileName(repo)} skills`, kind: 'skills', rootPath: repo })
  } finally {
    inflight.delete(projectId)
  }
}

/** Keeps every project with a codebase showing that codebase's skills map. */
export function useCodebaseSkillsMaps() {
  const keys = useScop((s) => s.projects.map((p) => `${p.id}\0${p.repoPath ?? ''}\0${p.maps.length}`).join('\n'))
  useEffect(() => {
    for (const line of keys.split('\n')) {
      const [id, repo] = line.split('\0')
      if (id && repo) void ensureSkillsMap(id)
    }
  }, [keys])
}

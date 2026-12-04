import { createElement } from 'react'
import type { FolderInfo } from '@shared/bridge'
import type { Project } from '@shared/types'
import { bridge } from '@/bridge'
import { Button, toast } from '@/ds'
import { wakeDelegateForSetup } from '@/features/delegate'
import { setupContext } from '@/features/guide'
import { ensureSkillsMap } from '@/features/maps/codebaseSkills'
import { isFirstProjectUnnamed } from '@/state/defaults'
import { useScop } from '@/state/store'

/**
 * Opening a folder is creating a project: named after the folder, with the folder
 * as its codebase. A folder that already has a project switches to it. A folder
 * with Claude skills (or CLAUDE.md / AGENTS.md) shows them as a map straight away.
 */
export async function openFolderAsProject(path: string): Promise<void> {
  const info = await bridge.files.inspectFolder(path).catch(() => undefined)
  if (!info) {
    toast({ title: 'That isn’t a folder', body: 'Drop a folder (your repo, or any folder you work in) to open it as a project.' })
    return
  }
  const state = useScop.getState()
  // Mid-setup, in the guide, the Delegate takes it from here: it reads the folder and says so itself.
  const settingUp = state.view.kind === 'guide' && !!setupContext(state)
  const existing = state.projects.find((p) => p.repoPath && samePath(p.repoPath, info.path))
  if (existing) {
    state.setProject(existing.id)
    toast({ title: `Switched to ${existing.name}`, body: shortPath(info.path) })
    return
  }

  const project = adoptBlankProject(info) ?? createFolderProject(info)
  const skills = info.hasSkills ? await ensureSkillsMap(project.id) : undefined
  if (settingUp) {
    useScop.getState().navigate({ kind: 'guide' })
    return void wakeDelegateForSetup('project-opened')
  }
  if (skills) showSkills(project, skills.id)
  else toast({ title: `Opened ${project.name}`, body: `Agents for this project work in ${shortPath(info.path)}.` })
}

/** The untouched starter project ("My work", nothing in it) becomes the folder's project instead of sitting next to it. */
function adoptBlankProject(info: FolderInfo): Project | undefined {
  const state = useScop.getState()
  const blank = state.projects.find((p) => isFirstProjectUnnamed(p) && !p.repoPath && p.maps.length === 0 && !state.tasks.some((t) => t.projectId === p.id))
  if (!blank) return undefined
  state.updateProject(blank.id, { name: info.name, key: uniqueKey(info.name, blank.id), repoPath: info.path })
  state.setProject(blank.id)
  return useScop.getState().projects.find((p) => p.id === blank.id)
}

function createFolderProject(info: FolderInfo): Project {
  const state = useScop.getState()
  const project = state.addProject(info.name, uniqueKey(info.name))
  state.updateProject(project.id, { repoPath: info.path })
  return { ...project, repoPath: info.path }
}

function showSkills(project: Project, mapId: string) {
  const open = () => useScop.getState().navigate({ kind: 'maps', mapId })
  toast(
    {
      title: `Opened ${project.name}`,
      body: 'Its skills and agent instructions are in Maps.',
      action: createElement(Button, { size: 'sm', variant: 'secondary', onClick: open }, 'Show skills'),
    },
    10_000,
  )
}

/** Up to three letters from the name, made unique among projects ("OPA", then "OPAL", "OP2"…). */
export function uniqueKey(name: string, except?: string): string {
  const taken = new Set(useScop.getState().projects.filter((p) => p.id !== except).map((p) => p.key))
  const letters = name.replace(/[^a-z]/gi, '').toUpperCase() || 'PRJ'
  const candidates = [letters.slice(0, 3), letters.slice(0, 4), ...[2, 3, 4, 5, 6, 7, 8, 9].map((n) => `${letters.slice(0, 2)}${n}`)]
  return candidates.find((key) => key.length >= 2 && !taken.has(key)) ?? `${letters.slice(0, 2)}${Date.now() % 100}`
}

const samePath = (a: string, b: string) => a.replace(/\/+$/, '') === b.replace(/\/+$/, '')
const shortPath = (path: string) => path.replace(/^\/(Users|home)\/[^/]+/, '~')

import type { MapFile } from '@shared/types'
import { readMapFile } from './map-file'
import { walkFiles } from './walk'

/** Folders whose markdown files are all skills or rules, wherever they sit in the repo. */
const SKILL_DIRS = ['.claude/skills', '.agents/skills', '.cursor/rules']
/** Instruction files picked up at any scanned depth. */
const INSTRUCTION_FILES = new Set(['CLAUDE.md', 'AGENTS.md'])
/** Hidden folders worth entering: only the ones that can hold skills. */
const TOOL_DIRS = new Set(['.claude', '.agents', '.cursor'])
/** How deep to look for nested packages (monorepos, app + package folders). */
const MAX_DEPTH = 4
/** A ceiling so a pathological folder can't flood the map (and the renderer) with thousands of notes. */
const MAX_FILES = 5000

/** Finds skill and instruction files in a codebase. Paths are relative to `repo`. */
export async function scanSkills(repo: string): Promise<MapFile[]> {
  const files: MapFile[] = []
  for await (const path of walkFiles(repo, shouldEnter, { skipCheckouts: true })) {
    if (!isSkillFile(path)) continue
    files.push(await readMapFile(repo, path))
    if (files.length >= MAX_FILES) break
  }
  return files
}

function shouldEnter(dir: string, depth: number): boolean {
  if (isInSkillDir(dir)) return true
  const name = dir.slice(dir.lastIndexOf('/') + 1)
  if (name.startsWith('.') && !TOOL_DIRS.has(name)) return false
  return depth <= MAX_DEPTH
}

function isSkillFile(path: string): boolean {
  const name = path.slice(path.lastIndexOf('/') + 1)
  if (INSTRUCTION_FILES.has(name)) return true
  // Cursor rules are markdown with front matter, saved as .mdc.
  return isInSkillDir(path) && /\.mdc?$/.test(name)
}

function isInSkillDir(path: string): boolean {
  const wrapped = `/${path}/`
  return SKILL_DIRS.some((dir) => wrapped.includes(`/${dir}/`))
}

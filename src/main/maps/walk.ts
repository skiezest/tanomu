import { readdir } from 'node:fs/promises'
import { join } from 'node:path'

/** Folders never worth reading: dependencies, VCS internals and build products. */
const IGNORED_DIRS = new Set(['node_modules', '.git', 'Pods', 'DerivedData', 'build'])

/** Decides whether to descend into a folder, given its "/"-separated path relative to the root. */
export type EnterDir = (relativeDir: string, depth: number) => boolean

export interface WalkOptions {
  /** Skips folders below the root that are checkouts of their own (git worktrees, nested clones): they repeat the repo's files. */
  skipCheckouts?: boolean
}

/** Yields the "/"-separated relative paths of all files under `root`, depth first. */
export async function* walkFiles(root: string, enter: EnterDir, options: WalkOptions = {}, relativeDir = '', depth = 0): AsyncGenerator<string> {
  const entries = await readdir(join(root, relativeDir), { withFileTypes: true }).catch(() => [])
  if (options.skipCheckouts && depth > 0 && entries.some((entry) => entry.name === '.git')) return
  for (const entry of entries) {
    const relativePath = relativeDir ? `${relativeDir}/${entry.name}` : entry.name
    if (entry.isDirectory()) {
      if (!IGNORED_DIRS.has(entry.name) && enter(relativePath, depth + 1)) {
        yield* walkFiles(root, enter, options, relativePath, depth + 1)
      }
    } else if (entry.isFile()) {
      yield relativePath
    }
  }
}

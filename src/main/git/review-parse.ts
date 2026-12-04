import type { ChangeStatus, ChangedFile } from '@shared/review'

/** Pure helpers for the review area: git's -z listings, which files to hold back, which paths to watch. */

/** Above this many changed lines a file's diff is fetched only when asked for. */
export const LARGE_FILE_LINES = 1500

export interface NameStatus {
  status: ChangeStatus
  path: string
  oldPath?: string
}

const STATUS: Record<string, ChangeStatus> = { A: 'added', M: 'modified', D: 'deleted', R: 'renamed', C: 'copied', T: 'modified' }

/** Parses `git diff --name-status -z`: "M\0path\0", "R087\0old\0new\0". */
export function parseNameStatus(output: string): NameStatus[] {
  const fields = output.split('\0')
  const result: NameStatus[] = []
  for (let i = 0; i < fields.length; ) {
    const code = fields[i++]
    if (!code) continue
    const status = STATUS[code[0]] ?? 'modified'
    if (status === 'renamed' || status === 'copied') {
      const oldPath = fields[i++]
      const path = fields[i++]
      result.push({ status, path, oldPath })
    } else result.push({ status, path: fields[i++] })
  }
  return result
}

export interface NumStat {
  path: string
  additions: number
  deletions: number
  binary: boolean
}

/** Parses `git diff --numstat -z`: "3\t1\tpath\0", renames as "3\t1\t\0old\0new\0", binary as "-\t-\t…". */
export function parseNumStat(output: string): NumStat[] {
  const fields = output.split('\0')
  const result: NumStat[] = []
  for (let i = 0; i < fields.length; ) {
    const head = fields[i++]
    if (!head) continue
    const [added, deleted, inlinePath] = head.split('\t')
    let path = inlinePath
    if (inlinePath === '') {
      i++ // the old path
      path = fields[i++]
    }
    const binary = added === '-' && deleted === '-'
    result.push({ path, additions: binary ? 0 : Number(added), deletions: binary ? 0 : Number(deleted), binary })
  }
  return result
}

/** Lockfiles, minified bundles and generated sources: worth knowing they changed, rarely worth reading. */
export function isGenerated(path: string): boolean {
  const name = path.split('/').pop() ?? path
  return (
    LOCKFILES.has(name) ||
    /\.min\.(js|css)$/.test(name) ||
    /\.(pbxproj|xcworkspacedata|snap)$/.test(name) ||
    /(^|\/)(generated|__generated__)\//.test(path)
  )
}

export const LOCKFILES = new Set([
  'package-lock.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'bun.lockb',
  'bun.lock',
  'Podfile.lock',
  'Package.resolved',
  'Cartfile.resolved',
  'Cargo.lock',
  'Gemfile.lock',
  'poetry.lock',
  'uv.lock',
  'composer.lock',
  'go.sum',
  'gradle.lockfile',
])

/** Joins status and stats into the file list, in path order. */
export function mergeChanges(statuses: NameStatus[], stats: NumStat[], signatures: Map<string, string>): ChangedFile[] {
  const byPath = new Map(stats.map((s) => [s.path, s]))
  return statuses
    .map((entry) => {
      const stat = byPath.get(entry.path)
      const additions = stat?.additions ?? 0
      const deletions = stat?.deletions ?? 0
      const file: ChangedFile = {
        path: entry.path,
        status: entry.status,
        additions,
        deletions,
        binary: stat?.binary ?? false,
        large: additions + deletions > LARGE_FILE_LINES,
        generated: isGenerated(entry.path),
        signature: signatures.get(entry.path) ?? `${entry.status}:${additions}:${deletions}`,
      }
      if (entry.oldPath) file.oldPath = entry.oldPath
      return file
    })
    .sort((a, b) => a.path.localeCompare(b.path))
}

const IGNORED_DIRS = new Set([
  'node_modules',
  'dist',
  'build',
  'out',
  '.next',
  '.nuxt',
  '.turbo',
  '.cache',
  '.parcel-cache',
  'coverage',
  'DerivedData',
  '.build',
  '.swiftpm',
  'Pods',
  '.gradle',
  'target',
  '__pycache__',
  '.venv',
  'venv',
  '.idea',
])

/**
 * Whether a change at `path` (relative to the worktree) can't affect the review:
 * dependency and build folders, editor noise, and git's internals other than
 * HEAD and refs (which move on commit and checkout).
 */
export function isIgnoredWatchPath(path: string): boolean {
  const parts = path.split(/[\\/]/).filter(Boolean)
  if (!parts.length) return false
  if (parts[0] === '.git') return !(parts[1] === 'HEAD' || parts[1] === 'refs' || parts[1] === 'packed-refs')
  if (parts.some((part) => IGNORED_DIRS.has(part))) return true
  const name = parts[parts.length - 1]
  return name === '.DS_Store' || /\.(swp|swx|tmp)$/.test(name) || name.endsWith('~') || /^\.#/.test(name)
}

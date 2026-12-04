import type { ID } from './types'

/**
 * Code review of a task's changes: the files its agent changed in the task's
 * worktree against the base it branched from, committed and uncommitted, as
 * parsed unified diffs. Plain JSON so it travels over IPC (and later the wire).
 */

/** What to diff: a working directory, against the merge base with `base` (or HEAD when there is none). */
export interface ReviewTarget {
  /** The task, so the in-browser bridge can serve its demo diff and events can be routed. */
  taskId: ID
  /** The worktree (or repository) folder. */
  path: string
  /** Branch or commit the work started from. Undefined diffs uncommitted changes against HEAD. */
  base?: string
  /** A commit range instead of the working tree: what `head` adds on top of where it forks from `base`. Committed changes only. */
  head?: string
}

export type ChangeStatus = 'added' | 'modified' | 'deleted' | 'renamed' | 'copied' | 'untracked'

export interface ChangedFile {
  /** Path in the working tree (the new path of a rename), "/" separated. */
  path: string
  /** The path before a rename or copy. */
  oldPath?: string
  status: ChangeStatus
  additions: number
  deletions: number
  binary: boolean
  /** Too big to load with the rest; its diff is fetched on request. */
  large: boolean
  /** Generated or vendored (lockfiles, minified): shown collapsed. */
  generated: boolean
  /** Changes whenever the file's content changes, so the UI refetches only those diffs. */
  signature: string
}

export interface ReviewChanges {
  /** The base as asked for ("main"), or "HEAD". */
  base: string
  /** The commit the diff is taken against. */
  mergeBase: string
  /** Current branch of the worktree ("HEAD" when detached). */
  branch: string
  files: ChangedFile[]
  /** When this snapshot was taken (epoch ms). */
  at: number
}

export type DiffLineKind = 'context' | 'add' | 'del'

export interface DiffLine {
  kind: DiffLineKind
  /** Line number on the old side (context and deletions). */
  oldNo?: number
  /** Line number on the new side (context and additions). */
  newNo?: number
  text: string
  /** The line has no trailing newline in its file. */
  noNewline?: boolean
}

export interface DiffHunk {
  oldStart: number
  oldLines: number
  newStart: number
  newLines: number
  /** The function or section git names after the @@ range, if any. */
  section?: string
  lines: DiffLine[]
}

export interface FileDiff {
  path: string
  oldPath?: string
  status: ChangeStatus
  binary: boolean
  /** Withheld because it's too big; ask again with `full`. */
  tooLarge?: boolean
  hunks: DiffHunk[]
}

export type ReviewEvent =
  /** The worktree changed on disk (or got a commit): the new file list. */
  | { type: 'changed'; taskId: ID; changes: ReviewChanges }
  | { type: 'problem'; taskId: ID; message: string }

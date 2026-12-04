/** Pure helpers for git worktrees, kept free of I/O so they can be unit tested. */

export interface WorktreeInfo {
  path: string
  /** Short branch name, or "HEAD" for a detached worktree. */
  branch: string
}

/** Parses `git worktree list --porcelain`: blank-line separated blocks of "key value" lines. */
export function parseWorktreeList(porcelain: string): WorktreeInfo[] {
  return porcelain
    .split(/\n\s*\n/)
    .map((block) => {
      const fields = new Map(
        block
          .split('\n')
          .filter(Boolean)
          .map((line) => {
            const space = line.indexOf(' ')
            return space === -1 ? [line, ''] : [line.slice(0, space), line.slice(space + 1)]
          }),
      )
      const path = fields.get('worktree')
      if (!path) return undefined
      return { path, branch: fields.get('branch')?.replace(/^refs\/heads\//, '') ?? 'HEAD' }
    })
    .filter((worktree): worktree is WorktreeInfo => worktree !== undefined)
}

/** A branch name as a single folder name: "scop/SCP-12 fix" → "scop-SCP-12-fix". */
export function branchSlug(branch: string): string {
  return branch.replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '') || 'branch'
}

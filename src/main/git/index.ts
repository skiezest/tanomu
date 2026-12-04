import { mkdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { conflictMessage } from '@shared/approval'
import { run } from '../exec'
import type { AreaHandlers } from '../ipc-contract'
import { runWorktreeSetup } from './run-setup'
import { branchSlug, parseWorktreeList } from './worktrees'

const git = (repo: string, ...args: string[]) => run('git', args, { cwd: repo })

/** Branches and worktrees, so each task can work on its own branch in its own folder. */
export const gitHandlers: AreaHandlers<'git'> = {
  async isRepo(path) {
    try {
      return (await git(path, 'rev-parse', '--is-inside-work-tree')) === 'true'
    } catch {
      return false
    }
  },

  async branches(repo) {
    const output = await git(repo, 'for-each-ref', '--format=%(refname:short)', 'refs/heads')
    return output ? output.split('\n') : []
  },

  /**
   * Creates ~/.scop/worktrees/<repo>/<branch>, on a new branch from `base` (default: current HEAD's branch).
   * Not under Application Support: repos' hook commands often use $CLAUDE_PROJECT_DIR unquoted, and a space in
   * the path makes every one of them fail, so the repo's own gates silently stop running for the agent.
   */
  async worktreeAdd(repo, branch, base) {
    const resolvedBase = base || (await git(repo, 'rev-parse', '--abbrev-ref', 'HEAD'))
    const repoName = basename(await git(repo, 'rev-parse', '--show-toplevel'))
    const path = join(homedir(), '.scop', 'worktrees', repoName, branchSlug(branch))
    await mkdir(dirname(path), { recursive: true })

    // Reuse the branch when it already exists (e.g. a task resumed after its worktree was removed).
    const exists = await git(repo, 'show-ref', '--verify', '--quiet', `refs/heads/${branch}`).then(() => true, () => false)
    if (exists) await git(repo, 'worktree', 'add', path, branch)
    else await git(repo, 'worktree', 'add', '-b', branch, path, resolvedBase)

    return { path, branch, base: resolvedBase }
  },

  /** Refuses to remove a worktree with uncommitted changes; git's message says so. */
  async worktreeRemove(repo, path) {
    await git(repo, 'worktree', 'remove', path)
  },

  worktreeSetup: (request) => runWorktreeSetup(request),

  async worktreeList(repo) {
    return parseWorktreeList(await git(repo, 'worktree', 'list', '--porcelain'))
  },

  async mergeBranch(repo, branch, base, worktree) {
    if (await isDirty(worktree)) throw new Error(`The task’s worktree has uncommitted changes, which wouldn’t be merged. Ask the agent to commit them, then approve again.`)
    if ((await git(repo, 'rev-list', '--count', `${base}..${branch}`)) === '0') return false
    const checkedOut = parseWorktreeList(await git(repo, 'worktree', 'list', '--porcelain')).find((w) => w.branch === base)
    if (!checkedOut) {
      // Nowhere to run a merge: move the base forward only when that loses nothing.
      const fastForward = await git(repo, 'merge-base', '--is-ancestor', base, branch).then(() => true, () => false)
      if (!fastForward) throw new Error(`${base} isn’t checked out in any folder and ${branch} can’t fast-forward it. Check out ${base} in the repository, then approve again.`)
      const [from, to] = await Promise.all([git(repo, 'rev-parse', `refs/heads/${base}`), git(repo, 'rev-parse', `refs/heads/${branch}`)])
      await git(repo, 'update-ref', '-m', `scop: fast-forward ${base} to ${branch}`, `refs/heads/${base}`, to, from)
      return true
    }
    const inTheWay = await changesInTheWay(checkedOut.path, base, branch)
    if (inTheWay) throw new Error(inTheWay)
    try {
      await git(checkedOut.path, 'merge', '--no-ff', '--no-edit', branch)
    } catch (error) {
      const conflicted = await git(checkedOut.path, 'diff', '--name-only', '--diff-filter=U').catch(() => '')
      await git(checkedOut.path, 'merge', '--abort').catch(() => undefined)
      throw conflicted ? new Error(conflictMessage(branch, base, conflicted)) : error
    }
    return true
  },
}

/**
 * What stops merging `branch` in the folder that has `base` checked out, if anything. Uncommitted
 * edits to files the branch doesn't touch (notes being written on main) ride along untouched, as git
 * itself allows; staged changes stop git's merge outright, and edits to the branch's own files would
 * be overwritten.
 */
async function changesInTheWay(folder: string, base: string, branch: string): Promise<string | undefined> {
  const names = (output: string) => output.split('\0').filter(Boolean)
  const staged = names(await git(folder, 'diff', '--cached', '--name-only', '-z'))
  if (staged.length) return `${folder} has staged changes on ${base} (${listFiles(staged)}). Commit or unstage them, then approve again.`
  const edited = names(await git(folder, 'diff', '--name-only', '-z'))
  if (!edited.length) return undefined
  const touched = new Set(names(await git(folder, 'diff', '--name-only', '--no-renames', '-z', `${base}...${branch}`)))
  const clash = edited.filter((file) => touched.has(file))
  if (clash.length) return `${folder} has uncommitted changes on ${base} to files ${branch} also changes (${listFiles(clash)}). Commit or stash them, then approve again.`
  return undefined
}

const listFiles = (files: string[]) => `${files.slice(0, 5).join(', ')}${files.length > 5 ? ` and ${files.length - 5} more` : ''}`

/** Uncommitted changes to tracked files; untracked files neither block a merge nor get lost by one. */
async function isDirty(path: string): Promise<boolean> {
  return (await git(path, 'status', '--porcelain', '--untracked-files=no')) !== ''
}

import { execFile } from 'node:child_process'
import { open, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { parseUnifiedDiff } from '@shared/diff-parse'
import type { ChangedFile, FileDiff, ReviewChanges, ReviewTarget } from '@shared/review'
import { LARGE_FILE_LINES, isGenerated, mergeChanges, parseNameStatus, parseNumStat } from './review-parse'

/**
 * The review's view of a worktree: what changed against the base the task
 * started from (committed, uncommitted and untracked), and each file's diff.
 */

/** Diffs bigger than this are withheld unless asked for in full. */
const LARGE_DIFF_BYTES = 1_500_000
/** Untracked files beyond this many aren't listed (a forgotten build folder shouldn't flood the review). */
const MAX_UNTRACKED = 300
/** Bytes read to count an untracked file's lines and tell text from binary. */
const SNIFF_BYTES = 2_000_000

/** Fixed output regardless of the user's git config: plain a/ b/ prefixes, unquoted UTF-8 paths, no colour or external diff tools. */
const GIT_CONFIG = ['-c', 'core.quotePath=false', '-c', 'diff.noprefix=false', '-c', 'diff.mnemonicPrefix=false', '-c', 'color.ui=false']
const DIFF_FLAGS = ['--no-color', '--no-ext-diff', '--src-prefix=a/', '--dst-prefix=b/', '-M']

/** Runs git and resolves with its raw stdout. `diff --no-index` exits 1 when files differ, so callers may allow it. */
export function git(cwd: string, args: string[], okCodes: number[] = [0]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile('git', [...GIT_CONFIG, ...args], { cwd, maxBuffer: 64 * 1024 * 1024, timeout: 30_000 }, (error, stdout, stderr) => {
      const code = error ? (typeof error.code === 'number' ? error.code : -1) : 0
      if (!error || okCodes.includes(code)) resolve(stdout)
      else reject(new Error(stderr.split('\n').find((l) => /^(fatal|error):/.test(l))?.replace(/^\w+: /, '') || error.message))
    })
  })
}

/** Trunk-like branches a task's branch may really have started from, besides the base it was given. */
const TRUNKS = ['main', 'master', 'staging', 'develop', 'dev']

/**
 * The commit to diff against: the merge base with `base` that is closest to
 * HEAD. The base recorded at the start can be a stale local branch (the
 * checkout sat on an old `main` while the agent rebased onto `origin/staging`),
 * and its merge base then drags in months of other people's work. So the
 * remote copy of the base and the repo's trunks are candidates too, and the
 * one that leaves the fewest commits on the task's side wins. A branch that
 * already contains HEAD (the work was merged) can't be a base: against it the
 * task would show no changes at all.
 */
async function resolveBase(target: ReviewTarget): Promise<string> {
  if (!target.base) return 'HEAD'
  const cwd = target.path
  const head = (await git(cwd, ['rev-parse', 'HEAD']).catch(() => '')).trim()
  const ownBranch = (await git(cwd, ['rev-parse', '--abbrev-ref', 'HEAD']).catch(() => '')).trim()
  const remoteHead = (await git(cwd, ['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD']).catch(() => '')).trim()
  const names = [target.base, `origin/${target.base}`, remoteHead, ...TRUNKS.flatMap((t) => [t, `origin/${t}`])]
  const candidates = [...new Set(names.filter((n) => n && n !== ownBranch && n !== `origin/${ownBranch}`))]

  let best: { commit: string; ahead: number } | undefined
  for (const name of candidates) {
    const tip = (await git(cwd, ['rev-parse', '--verify', '--quiet', `${name}^{commit}`]).catch(() => '')).trim()
    if (!tip) continue
    const mergeBase = (await git(cwd, ['merge-base', tip, 'HEAD']).catch(() => '')).trim()
    if (!mergeBase || (mergeBase === head && name !== target.base)) continue
    const ahead = Number((await git(cwd, ['rev-list', '--count', `${mergeBase}..HEAD`]).catch(() => '')).trim())
    if (!Number.isFinite(ahead)) continue
    if (!best || ahead < best.ahead) best = { commit: mergeBase, ahead }
  }
  if (best) return best.commit
  const commit = await git(cwd, ['rev-parse', '--verify', '--quiet', `${target.base}^{commit}`]).catch(() => '')
  return commit.trim() || 'HEAD'
}

/** Exported for tests. */
export const baseForReview = resolveBase

/** For a commit range: where `head` forks from `base`. Without a base, its parent. */
async function rangeBase(target: ReviewTarget & { head: string }): Promise<string> {
  const head = (await git(target.path, ['rev-parse', '--verify', '--quiet', `${target.head}^{commit}`]).catch(() => '')).trim()
  if (!head) throw new Error(`There is no branch or commit "${target.head}" in this repository.`)
  if (!target.base) return `${head}^`
  const base = (await git(target.path, ['rev-parse', '--verify', '--quiet', `${target.base}^{commit}`]).catch(() => '')).trim()
  if (!base) throw new Error(`There is no branch or commit "${target.base}" in this repository.`)
  return (await git(target.path, ['merge-base', base, head])).trim()
}

/** A commit range's files: committed changes only, so nothing in the working tree counts. */
async function rangeChanges(target: ReviewTarget & { head: string }): Promise<ReviewChanges> {
  const against = await rangeBase(target)
  const head = (await git(target.path, ['rev-parse', `${target.head}^{commit}`])).trim()
  const [names, stats] = await Promise.all([
    git(target.path, ['diff', ...DIFF_FLAGS, '--name-status', '-z', against, head]),
    git(target.path, ['diff', ...DIFF_FLAGS, '--numstat', '-z', against, head]),
  ])
  const statuses = parseNameStatus(names)
  // A commit never changes, so its id is each file's signature.
  const signatures = new Map(statuses.map((entry) => [entry.path, head]))
  const files = mergeChanges(statuses, parseNumStat(stats), signatures).sort((a, b) => a.path.localeCompare(b.path))
  return { base: target.base ?? `${target.head}^`, mergeBase: against, branch: target.head, files, at: Date.now() }
}

export async function reviewChanges(target: ReviewTarget): Promise<ReviewChanges> {
  if (target.head) return rangeChanges({ ...target, head: target.head })
  const against = await resolveBase(target)
  const [names, stats, untracked, branch] = await Promise.all([
    git(target.path, ['diff', ...DIFF_FLAGS, '--name-status', '-z', against]),
    git(target.path, ['diff', ...DIFF_FLAGS, '--numstat', '-z', against]),
    git(target.path, ['ls-files', '--others', '--exclude-standard', '-z']),
    git(target.path, ['rev-parse', '--abbrev-ref', 'HEAD']).catch(() => 'HEAD'),
  ])
  const statuses = parseNameStatus(names)
  const numbers = parseNumStat(stats)
  const signatures = new Map<string, string>()
  await Promise.all(statuses.map(async (entry) => signatures.set(entry.path, await signature(target.path, entry.path, entry.status === 'deleted'))))

  const tracked = mergeChanges(statuses, numbers, signatures)
  const extra = await Promise.all(
    untracked
      .split('\0')
      .filter(Boolean)
      .slice(0, MAX_UNTRACKED)
      .map((path) => untrackedFile(target.path, path)),
  )
  const files = [...tracked, ...extra.filter((f): f is ChangedFile => !!f)].sort((a, b) => a.path.localeCompare(b.path))
  return { base: target.base ?? 'HEAD', mergeBase: against, branch: branch.trim() || 'HEAD', files, at: Date.now() }
}

/** Size and modification time: changes whenever the file is written, without reading it. */
async function signature(root: string, path: string, deleted: boolean): Promise<string> {
  if (deleted) return 'deleted'
  const info = await stat(join(root, path)).catch(() => undefined)
  return info ? `${info.size}:${Math.round(info.mtimeMs)}` : 'missing'
}

async function untrackedFile(root: string, path: string): Promise<ChangedFile | undefined> {
  const full = join(root, path)
  const info = await stat(full).catch(() => undefined)
  if (!info?.isFile()) return undefined
  const handle = await open(full, 'r')
  try {
    const buffer = Buffer.alloc(Math.min(info.size, SNIFF_BYTES))
    await handle.read(buffer, 0, buffer.length, 0)
    const binary = buffer.subarray(0, 8000).includes(0)
    let lines = 0
    if (!binary) for (const byte of buffer) if (byte === 10) lines++
    if (!binary && buffer.length && buffer[buffer.length - 1] !== 10) lines++
    const truncated = info.size > SNIFF_BYTES
    return {
      path,
      status: 'untracked',
      additions: lines,
      deletions: 0,
      binary,
      large: truncated || lines > LARGE_FILE_LINES,
      generated: isGenerated(path),
      signature: `${info.size}:${Math.round(info.mtimeMs)}`,
    }
  } finally {
    await handle.close()
  }
}

/** One file's diff against the commit `against` (from reviewChanges), parsed into hunks. */
export async function reviewFileDiff(
  target: ReviewTarget,
  against: string,
  file: Pick<ChangedFile, 'path' | 'oldPath' | 'status'>,
  options: { full?: boolean } = {},
): Promise<FileDiff> {
  const output =
    file.status === 'untracked'
      ? await git(target.path, ['diff', ...DIFF_FLAGS, '--no-index', '--', '/dev/null', file.path], [0, 1])
      : await git(target.path, ['diff', ...DIFF_FLAGS, against, ...(target.head ? [`${target.head}^{commit}`] : []), '--', ...(file.oldPath ? [file.oldPath] : []), file.path])

  const withheld: FileDiff = { path: file.path, oldPath: file.oldPath, status: file.status, binary: false, tooLarge: true, hunks: [] }
  if (!options.full && output.length > LARGE_DIFF_BYTES) return withheld

  const parsed = parseUnifiedDiff(output).find((f) => f.path === file.path) ?? parseUnifiedDiff(output)[0]
  if (!parsed) return { path: file.path, oldPath: file.oldPath, status: file.status, binary: false, hunks: [] }
  return { ...parsed, status: file.status === 'untracked' ? 'untracked' : parsed.status }
}

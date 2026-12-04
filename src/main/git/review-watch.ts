import { watch, type FSWatcher } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import type { ID } from '@shared/types'
import type { ReviewEvent, ReviewTarget } from '@shared/review'
import type { AreaHandlers } from '../ipc-contract'
import { git, reviewChanges, reviewFileDiff } from './review'
import { isIgnoredWatchPath } from './review-parse'

/** Quiet time after the last write before the diff is recomputed. */
const DEBOUNCE_MS = 250
/** An agent writing continuously still gets an update this often. */
const MAX_WAIT_MS = 1200
/** When file watching isn't available, how often to look instead. */
const POLL_MS = 3000

interface Watch {
  target: ReviewTarget
  watchers: FSWatcher[]
  poll?: ReturnType<typeof setInterval>
  timer?: ReturnType<typeof setTimeout>
  /** When the first unhandled change arrived, for MAX_WAIT_MS. */
  firstChangeAt?: number
  running: boolean
  dirty: boolean
  /** The last file list sent, to send only real changes. */
  last?: string
  closed: boolean
}

/**
 * The review area: diffs on request, and while a review is open, a watch on the
 * worktree that pushes the new file list whenever something in it changes:
 * edits, new files, commits (HEAD and refs), checkouts.
 */
export function createReviewService(emit: (event: ReviewEvent) => void) {
  const watches = new Map<ID, Watch>()

  const refresh = async (taskId: ID, entry: Watch) => {
    if (entry.closed) return
    if (entry.running) {
      entry.dirty = true
      return
    }
    entry.running = true
    entry.firstChangeAt = undefined
    try {
      const changes = await reviewChanges(entry.target)
      const key = JSON.stringify({ ...changes, at: 0 })
      if (!entry.closed && key !== entry.last) {
        entry.last = key
        emit({ type: 'changed', taskId, changes })
      }
    } catch (error) {
      if (!entry.closed) emit({ type: 'problem', taskId, message: error instanceof Error ? error.message : String(error) })
    } finally {
      entry.running = false
      if (entry.dirty) {
        entry.dirty = false
        schedule(taskId, entry)
      }
    }
  }

  const schedule = (taskId: ID, entry: Watch) => {
    const at = Date.now()
    entry.firstChangeAt ??= at
    clearTimeout(entry.timer)
    const wait = at - entry.firstChangeAt >= MAX_WAIT_MS ? 0 : DEBOUNCE_MS
    entry.timer = setTimeout(() => void refresh(taskId, entry), wait)
  }

  const fallBackToPolling = (taskId: ID, entry: Watch) => {
    for (const watcher of entry.watchers) watcher.close()
    entry.watchers = []
    entry.poll ??= setInterval(() => void refresh(taskId, entry), POLL_MS)
  }

  const listen = (taskId: ID, entry: Watch, path: string, recursive: boolean, accept: (name: string) => boolean) => {
    try {
      const watcher = watch(path, { recursive, persistent: false }, (_event, name) => {
        if (name === null || accept(name.toString())) schedule(taskId, entry)
      })
      watcher.on('error', () => fallBackToPolling(taskId, entry))
      entry.watchers.push(watcher)
    } catch {
      fallBackToPolling(taskId, entry)
    }
  }

  const stopWatch = (taskId: ID) => {
    const entry = watches.get(taskId)
    if (!entry) return
    entry.closed = true
    clearTimeout(entry.timer)
    if (entry.poll) clearInterval(entry.poll)
    for (const watcher of entry.watchers) watcher.close()
    watches.delete(taskId)
  }

  const handlers: AreaHandlers<'review'> = {
    changes: (target) => reviewChanges(target),
    fileDiff: (target, against, file, options) => reviewFileDiff(target, against, file, options),

    async watch(target) {
      stopWatch(target.taskId)
      const entry: Watch = { target, watchers: [], running: false, dirty: false, closed: false }
      watches.set(target.taskId, entry)

      // The working tree, minus dependencies, build output and git's object churn.
      listen(target.taskId, entry, target.path, true, (name) => !isIgnoredWatchPath(name))

      // A worktree's HEAD lives in the main repository's .git/worktrees/<name>, and
      // branches in the shared refs: watch those so commits show up too.
      const [gitDir, commonDir] = await Promise.all([
        git(target.path, ['rev-parse', '--git-dir']).then((p) => absolute(target.path, p)),
        git(target.path, ['rev-parse', '--git-common-dir']).then((p) => absolute(target.path, p)),
      ]).catch(() => [undefined, undefined])
      if (entry.closed) return
      const inside = (dir?: string) => !dir || dir.startsWith(join(target.path, '.git'))
      if (gitDir && !inside(gitDir)) listen(target.taskId, entry, gitDir, false, (name) => name === 'HEAD')
      if (commonDir && !inside(commonDir)) {
        listen(target.taskId, entry, join(commonDir, 'refs'), true, () => true)
        listen(target.taskId, entry, commonDir, false, (name) => name === 'packed-refs')
      }
      void refresh(target.taskId, entry)
    },

    async unwatch(taskId) {
      stopWatch(taskId)
    },
  }

  return {
    handlers,
    shutdown: () => [...watches.keys()].forEach(stopWatch),
  }
}

const absolute = (cwd: string, path: string) => {
  const trimmed = path.trim()
  return isAbsolute(trimmed) ? trimmed : join(cwd, trimmed)
}

import type { ChangedFile, ReviewChanges, ReviewTarget } from '@shared/review'
import type { ReviewMaterial } from '@shared/review-materials'
import type { Project, Task } from '@shared/types'
import { bridge } from '@/bridge'
import { freshLines } from './diffChanges'
import { useReview, type LoadedFile } from './reviewStore'
import { captureScrollAnchor } from './scrollAnchor'
import { treeOrder } from './fileTree'
import { viewedState } from './viewed'

/**
 * Loading an open review and keeping it live: the file list, each file's diff
 * (reloaded only when its signature changes), and pushes from the worktree
 * watcher or the agent's edits.
 */

/** Diffs fetched at once when a review opens. */
const CONCURRENCY = 4
/** Diffs loaded up front; the rest load as they scroll into view, so a 2,000-file change opens as fast as a small one. */
const EAGER = 20

/** What to diff for a task: its worktree against its base, else its folder's uncommitted changes. The browser demo diffs a sample. */
export function diffTargetOf(task: Task, project: Project): ReviewTarget | undefined {
  const worktree = task.workspace.worktree
  if (worktree) return { taskId: task.id, path: worktree.path, base: worktree.base }
  const path = task.workspace.cwd ?? project.repoPath
  if (path) return { taskId: task.id, path }
  return bridge.platform === 'web' ? { taskId: task.id, path: 'demo', base: 'main' } : undefined
}

/** What to diff for a diff material: its commit range, in its own repository or the task's folder. */
export function materialTargetOf(task: Task, project: Project, material: ReviewMaterial | undefined): ReviewTarget | undefined {
  if (material?.kind !== 'diff') return undefined
  const path = material.repo ?? diffTargetOf(task, project)?.path
  return path ? { taskId: task.id, path, base: material.base, head: material.head } : undefined
}

/** The task's diff materials, the ones the review screen can switch to. */
export const diffMaterialsOf = (task: Task): (ReviewMaterial & { kind: 'diff' })[] =>
  (task.review?.materials ?? []).filter((m): m is ReviewMaterial & { kind: 'diff' } => m.kind === 'diff')

/** Files whose diff is shown without asking: not binary, not too large, not folded. */
export const autoLoads = (file: ChangedFile) => !file.binary && (!file.large || !!useReview.getState().forced[file.path])

export async function refreshChanges(target: ReviewTarget): Promise<void> {
  try {
    applyChanges(target, await bridge.review.changes(target))
  } catch (error) {
    if (useReview.getState().taskId === target.taskId) useReview.setState({ problem: error instanceof Error ? error.message : String(error) })
  }
}

/** A new file list: keep diffs that didn't change, reload the ones that did, drop the rest. */
export function applyChanges(target: ReviewTarget, incoming: ReviewChanges): void {
  const state = useReview.getState()
  if (state.taskId !== target.taskId) return
  // Folder by folder, like the file tree, so the list and the scroll agree.
  const changes = { ...incoming, files: treeOrder(incoming.files) }
  const live = !!state.changes
  const files: Record<string, LoadedFile> = {}
  const stale: ChangedFile[] = []
  changes.files.forEach((file, index) => {
    const loaded = state.files[file.path]
    if (loaded && loaded.signature === file.signature) {
      files[file.path] = loaded
      return
    }
    // Reload what was on screen; anything else waits until it is scrolled to (see ensureDiff).
    const now = autoLoads(file) && (index < EAGER || !!loaded?.diff)
    files[file.path] = { ...loaded, signature: file.signature, loading: now, generation: loaded?.generation ?? 0, error: undefined }
    if (now) stale.push(file)
  })
  const generated = Object.fromEntries(changes.files.filter((f) => f.generated && !(f.path in state.folded)).map((f) => [f.path, true]))
  // Viewed files stay folded; one that changed after you viewed it opens again to be read.
  const viewed = Object.fromEntries(changes.files.filter((f) => viewedState(f, state.viewed) === 'viewed' && !(f.path in state.folded)).map((f) => [f.path, true]))
  const reopened = Object.fromEntries(stale.filter((f) => viewedState(f, state.viewed) === 'changed').map((f) => [f.path, false]))
  useReview.setState({
    changes,
    files,
    problem: undefined,
    folded: { ...generated, ...viewed, ...state.folded, ...reopened },
    selectedPath: state.selectedPath && files[state.selectedPath] ? state.selectedPath : changes.files[0]?.path,
    updatedAt: live && stale.length ? Date.now() : state.updatedAt,
  })
  void loadDiffs(target, changes.mergeBase, stale)
}

async function loadDiffs(target: ReviewTarget, against: string, files: ChangedFile[]) {
  const queue = [...files]
  const worker = async () => {
    for (let file = queue.shift(); file; file = queue.shift()) await loadDiff(target, against, file)
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, worker))
}

export async function loadDiff(target: ReviewTarget, against: string, file: ChangedFile, full = false): Promise<void> {
  try {
    const diff = await bridge.review.fileDiff(target, against, file, { full })
    const state = useReview.getState()
    const current = state.files[file.path]
    // A newer list superseded this file while it loaded.
    if (state.taskId !== target.taskId || !current || current.signature !== file.signature) return
    const fresh = current.diff ? freshLines(current.diff, diff) : undefined
    captureScrollAnchor()
    useReview.setState({
      files: {
        ...state.files,
        [file.path]: { ...current, diff, loading: false, fresh: fresh?.size ? fresh : undefined, generation: current.generation + (fresh?.size ? 1 : 0) },
      },
    })
  } catch (error) {
    const state = useReview.getState()
    const current = state.files[file.path]
    if (state.taskId !== target.taskId || !current) return
    useReview.setState({ files: { ...state.files, [file.path]: { ...current, loading: false, error: error instanceof Error ? error.message : String(error) } } })
  }
}

/** Loads a file's diff when it scrolls into view, if it wasn't loaded up front. */
export function ensureDiff(target: ReviewTarget, path: string): void {
  const { changes, files } = useReview.getState()
  const file = changes?.files.find((f) => f.path === path)
  const loaded = files[path]
  if (!changes || !file || !loaded || loaded.diff || loaded.loading || loaded.error || !autoLoads(file)) return
  useReview.setState({ files: { ...files, [path]: { ...loaded, loading: true } } })
  void loadDiff(target, changes.mergeBase, file)
}

/** Loads a file held back for its size. */
export function forceLoad(target: ReviewTarget, path: string): void {
  const { changes, files, forced } = useReview.getState()
  const file = changes?.files.find((f) => f.path === path)
  if (!changes || !file) return
  useReview.setState({ forced: { ...forced, [path]: true }, files: { ...files, [path]: { ...files[path], loading: true } } })
  void loadDiff(target, changes.mergeBase, file, true)
}

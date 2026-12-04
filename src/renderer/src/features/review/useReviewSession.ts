import { useEffect, useMemo } from 'react'
import type { FileDiff, ReviewTarget } from '@shared/review'
import type { ID, Project, ReviewComment, Task } from '@shared/types'
import { bridge } from '@/bridge'
import { useScop } from '@/state/store'
import { onDiff, reconcileComments, type LoadedDiffs } from './comments'
import { resetReview, useReview } from './reviewStore'
import { applyChanges, diffTargetOf, materialTargetOf, refreshChanges } from './session'

/** Agent tools whose finishing may have changed files in the worktree. */
const EDITS = /^(Edit|Write|MultiEdit|NotebookEdit|Bash|apply_patch|shell|exec_command)$/

/** How long after an agent edit to look, so a burst of edits is one refresh. */
const AGENT_REFRESH_MS = 400

/**
 * Opens a review for the task while the screen is up: loads the diff, watches
 * the worktree, refreshes when the agent finishes an edit, and stops it all on
 * the way out.
 */
export function useReviewSession(task: Task, project: Project, materialId?: ID): ReviewTarget | undefined {
  const material = materialId ? task.review?.materials?.find((m) => m.id === materialId) : undefined
  const target = material ? materialTargetOf(task, project, material) : diffTargetOf(task, project)
  const key = target ? `${target.path}\0${target.base ?? ''}\0${target.head ?? ''}` : ''
  // Same folder and base, same target: a new object per render must not restart the watch.
  const stable = useMemo(() => target, [key])

  useEffect(() => {
    resetReview(task.id, material?.id)
    if (!stable) return
    const taskId = task.id
    void refreshChanges(stable)
    bridge.review.watch(stable).catch((error: unknown) => useReview.setState({ problem: error instanceof Error ? error.message : String(error) }))

    const offReview = bridge.review.onEvent((event) => {
      if (event.taskId !== taskId) return
      if (event.type === 'changed') applyChanges(stable, event.changes)
      else useReview.setState({ problem: event.message })
    })

    let timer: number | undefined
    const offAgent = bridge.agent.onEvent((event) => {
      if (event.taskId !== taskId) return
      const thread = useScop.getState().tasks.find((t) => t.id === taskId)?.thread
      const finishedEdit =
        event.type === 'entry-update' &&
        'state' in event.patch &&
        event.patch.state === 'done' &&
        thread?.some((e) => e.id === event.entryId && e.kind === 'tool' && EDITS.test(e.tool))
      const runEnded = event.type === 'agent' && !!event.patch.state && event.patch.state !== 'running' && event.patch.state !== 'queued'
      if (!finishedEdit && !runEnded) return
      window.clearTimeout(timer)
      timer = window.setTimeout(() => void refreshChanges(stable), AGENT_REFRESH_MS)
    })

    return () => {
      offReview()
      offAgent()
      window.clearTimeout(timer)
      void bridge.review.unwatch(taskId).catch(() => undefined)
      resetReview()
    }
  }, [task.id, stable])

  useCommentFollowing(task, material?.id)
  return stable
}

/**
 * Keeps the comments on the diff on screen on their code as it reloads, and
 * notices the agent's changes to commented lines. Comments on another diff
 * (the task's own, or another material) are left alone.
 */
function useCommentFollowing(task: Task, material: ID | undefined) {
  const files = useReview((s) => s.files)
  const changes = useReview((s) => s.changes)

  useEffect(() => {
    const comments = task.review?.comments
    if (!changes || !comments?.length) return
    const here = comments.filter((c) => onDiff(c, material))
    if (!here.length) return
    const next = reconcileComments(here, loadedDiffs(changes.files.map((f) => f.path), files, here))
    if (next === here) return
    const byId = new Map(next.map((c) => [c.id, c]))
    useScop.getState().updateTask(task.id, { review: { ...task.review!, comments: comments.map((c) => byId.get(c.id) ?? c) } })
  }, [files, changes, task.id, task.review, material])
}

/** The diffs the review has, plus null for commented files that no longer change. */
export function loadedDiffs(paths: string[], files: Record<string, { diff?: FileDiff }>, comments: ReviewComment[]): LoadedDiffs {
  const loaded: LoadedDiffs = new Map()
  for (const path of paths) {
    const diff = files[path]?.diff
    if (diff && !diff.tooLarge) loaded.set(path, diff)
  }
  const listed = new Set(paths)
  for (const comment of comments) if (!listed.has(comment.path)) loaded.set(comment.path, null)
  return loaded
}

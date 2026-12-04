import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { ChangedFile, ReviewTarget } from '@shared/review'
import type { Task } from '@shared/types'
import { askedAnswers, commentReplies, onDiff, placeComments } from './comments'
import { DiffFile } from './DiffFile'
import { openDraft } from './reviewActions'
import { useReview } from './reviewStore'
import { restoreScrollAnchor, scrollSpy } from './scrollAnchor'
import { ensureDiff, forceLoad } from './session'
import { loadedDiffs } from './useReviewSession'
import { viewedState } from './viewed'

let spyFrame = 0

/** The file list follows the scroll: the file at the top of the pane is the selected one. */
function followScroll(event: React.UIEvent<HTMLDivElement>) {
  const pane = event.currentTarget
  cancelAnimationFrame(spyFrame)
  if (performance.now() < scrollSpy.holdUntil) return
  spyFrame = requestAnimationFrame(() => {
    const top = pane.getBoundingClientRect().top + 48
    const current = [...pane.querySelectorAll<HTMLElement>('[data-file]')].find((el) => el.getBoundingClientRect().bottom > top)
    const path = current?.dataset.file
    if (path && path !== useReview.getState().selectedPath) useReview.setState({ selectedPath: path })
  })
}

/** Every changed file, stacked, in one scroll: live updates keep your place. */
export const DiffPane = memo(function DiffPane({ task, target }: { task: Task; target: ReviewTarget }) {
  const changes = useReview((s) => s.changes)
  const files = useReview((s) => s.files)
  const layout = useReview((s) => s.layout)
  const folded = useReview((s) => s.folded)
  const viewed = useReview((s) => s.viewed)
  const cursor = useReview((s) => s.cursor)
  const selectedPath = useReview((s) => s.selectedPath)
  const draft = useReview((s) => s.draft)
  const selecting = useReview((s) => s.selecting)
  const lineCursor = useReview((s) => s.lineCursor)
  const material = useReview((s) => s.material)
  const showNotes = useReview((s) => s.notes)
  const guide = task.review?.guide

  // Only this diff's comments: one on a material (one PR of a stack) stays on that diff.
  const comments = useMemo(() => (task.review?.comments ?? []).filter((c) => onDiff(c, material)), [task.review, material])
  const placements = useMemo(
    () => placeComments(comments, loadedDiffs(changes?.files.map((f) => f.path) ?? [], files, comments), true),
    [comments, changes, files],
  )
  // Batched comments are answered by number (C3: …); one sent on its own by the agent's whole reply.
  const replies = useMemo(() => new Map([...commentReplies(comments, task.thread), ...askedAnswers(comments, task.thread)]), [comments, task.thread])

  // New diffs rendered: put the line you were reading back where it was.
  useLayoutEffect(restoreScrollAnchor, [files])

  // A drag over line numbers ends wherever the pointer is let go.
  const dragging = !!selecting
  useEffect(() => {
    if (!dragging) return
    const finish = () => {
      const current = useReview.getState().selecting
      if (!current) return
      openDraft({
        path: current.path,
        side: current.side,
        startLine: Math.min(current.anchorLine, current.line),
        endLine: Math.max(current.anchorLine, current.line),
        text: '',
      })
    }
    window.addEventListener('pointerup', finish, { once: true })
    return () => window.removeEventListener('pointerup', finish)
  }, [dragging])

  const pane = useRef<HTMLDivElement>(null)
  const watcher = useVisibility(pane, !!changes)

  if (!changes) return <div className="review-diff__scroll review-diff__scroll--loading" />

  return (
    <div ref={pane} className="review-diff__scroll" data-selecting={dragging ? '' : undefined} onScroll={followScroll}>
      {changes.files.map((file) => (
        <LazyFile key={file.path} file={file} folded={!!folded[file.path]} watcher={watcher} target={target} pinned={selectedPath === file.path || draft?.path === file.path}>
        <DiffFile
          key={file.path}
          taskId={task.id}
          file={file}
          loaded={files[file.path]}
          layout={layout}
          folded={!!folded[file.path]}
          viewed={viewedState(file, viewed)}
          selected={selectedPath === file.path}
          cursorHunk={cursor?.path === file.path ? cursor.hunk : undefined}
          comments={comments.filter((c) => c.path === file.path)}
          fileGuide={guide?.files.find((f) => f.path === file.path)}
          notes={showNotes ? guide?.notes.filter((n) => n.path === file.path) : undefined}
          placements={placements}
          replies={replies}
          draft={draft?.path === file.path ? draft : undefined}
          selecting={selecting?.path === file.path ? selecting : undefined}
          lineCursor={lineCursor?.path === file.path ? lineCursor : undefined}
          onLoadLarge={() => forceLoad(target, file.path)}
        />
        </LazyFile>
      ))}
      <div className="review-diff__end">End of changes</div>
    </div>
  )
})

type Watcher = { observe: (el: Element, onVisible: () => void) => () => void } | undefined

/** One IntersectionObserver for the whole pane, reaching well past its edges so files render before you get to them. */
function useVisibility(pane: React.RefObject<HTMLDivElement | null>, ready: boolean): Watcher {
  const [watcher, setWatcher] = useState<Watcher>()
  useEffect(() => {
    const root = pane.current
    if (!root) return
    const callbacks = new Map<Element, () => void>()
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) if (entry.isIntersecting) callbacks.get(entry.target)?.()
      },
      { root, rootMargin: '1600px 0px' },
    )
    setWatcher({
      observe: (el, onVisible) => {
        callbacks.set(el, onVisible)
        observer.observe(el)
        return () => {
          callbacks.delete(el)
          observer.unobserve(el)
        }
      },
    })
    return () => observer.disconnect()
  }, [pane, ready])
  return watcher
}

/** Rough height of a file not drawn yet, so the scrollbar and jumps land about right. */
const estimate = (file: ChangedFile, folded: boolean) =>
  folded ? 41 : 41 + (file.binary || file.large ? 52 : Math.min(file.additions + file.deletions + 4, 4000) * 20)

/**
 * A file drawn only once it nears the viewport, then kept. Its diff loads at
 * the same moment. A file drawn above what you're reading grows by the
 * difference from its estimate, so the scroll moves by the same amount.
 */
function LazyFile({ file, folded, watcher, target, pinned, children }: { file: ChangedFile; folded: boolean; watcher: Watcher; target: ReviewTarget; pinned: boolean; children: ReactNode }) {
  const [shown, setShown] = useState(pinned)
  const holder = useRef<HTMLDivElement>(null)
  const before = useRef<{ height: number; above: boolean }>(undefined)

  useEffect(() => {
    if (pinned) setShown(true)
  }, [pinned])

  useEffect(() => {
    const el = holder.current
    if (shown || !el || !watcher) return
    return watcher.observe(el, () => {
      const pane = el.closest('.review-diff__scroll')
      const box = el.getBoundingClientRect()
      before.current = { height: box.height, above: !!pane && box.bottom <= pane.getBoundingClientRect().top }
      setShown(true)
    })
  }, [shown, watcher])

  useEffect(() => {
    if (shown) ensureDiff(target, file.path)
  }, [shown, target, file.path])

  useLayoutEffect(() => {
    const was = before.current
    const el = holder.current
    before.current = undefined
    if (!was?.above || !el) return
    const pane = el.closest<HTMLElement>('.review-diff__scroll')
    if (pane) pane.scrollTop += el.getBoundingClientRect().height - was.height
  }, [shown])

  if (shown) return <div ref={holder} className="diff-lazy">{children}</div>
  return <div ref={holder} className="diff-lazy diff-lazy--pending" data-file={file.path} style={{ height: estimate(file, folded) }} />
}

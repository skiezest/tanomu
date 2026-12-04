import { useEffect, useMemo, useRef, useState } from 'react'
import { Group, Panel } from 'react-resizable-panels'
import { ChevronDown, ChevronRight, Columns2, FileDiff, FileQuestion, GitCompareArrows, MessageSquare, MoreHorizontal, Rows2, Sparkles } from '@/ds/icons'
import type { ID, Project, ReviewComment, Task } from '@shared/types'
import { Button, EmptyState, IconButton, IslandHeader, Menu, PANE_ROOM, Peek, Segmented, Shortcut, Splitter, Tooltip, useNarrowPane, type MenuItem } from '@/ds'
import { taskKey, useScop, useTask } from '@/state/store'
import { DiffPane } from './DiffPane'
import { ReviewBar } from './ReviewBar'
import { ReviewChat } from './ReviewChat'
import { ReviewFileList } from './ReviewFileList'
import { ReviewOverview } from './ReviewOverview'
import { REVIEW_CHAT_PANE, REVIEW_FILES_PANE, closeReview, explainDiff, openReview, showTab, toggleChat, toggleFiles, toggleLayout, toggleNotes } from './reviewActions'
import { onDiff } from './comments'
import { StopAgentButton } from '@/features/board/StopAgent'
import { isAgentBusy } from '@/features/board/taskMeta'
import { useReview } from './reviewStore'
import { useReviewSession } from './useReviewSession'
import { diffMaterialsOf } from './session'
import type { ReviewMaterial } from '@shared/review-materials'
import './Review.css'

/**
 * The Review screen: a task's change, full-window, one reading column. Overview
 * first (a page about the change and the verdict, with what each choice does),
 * then Changes: every changed file as a live diff you comment on line by line,
 * where questions asked on the lines are answered under them. The conversation
 * opens beside it only when asked for (t). Keyboard: 1/2 tabs, j/k files, n/p
 * hunks, ]/[ comments, v viewed, c comment, ⌘↵ send, a approve, s split view,
 * Esc back.
 */
export function ReviewView({ taskId, material }: { taskId: ID; material?: ID }) {
  const task = useTask(taskId)
  const project = useScop((s) => (task ? s.projects.find((p) => p.id === task.projectId) : undefined))
  if (!task || !project) {
    return (
      <>
        <IslandHeader />
        <EmptyState icon={<FileQuestion />} title="This task no longer exists" actions={<Button variant="secondary" onClick={closeReview}>Back</Button>} />
      </>
    )
  }
  return <ReviewPage key={task.id} task={task} project={project} materialId={material} />
}

const NO_COMMENTS: ReviewComment[] = []

function ReviewPage({ task, project, materialId }: { task: Task; project: Project; materialId?: ID }) {
  const material = diffMaterialsOf(task).find((m) => m.id === materialId)
  const target = useReviewSession(task, project, material?.id)
  // A material is a diff you asked to see: open on it.
  useEffect(() => {
    if (material) showTab('changes')
  }, [material?.id])
  const problem = useReview((s) => s.problem)
  const count = useReview((s) => s.changes?.files.length)
  const tab = useReview((s) => s.tab)
  // A branch that changed nothing (a rebase of another PR, research) has no diff to show: the review is the result itself.
  const diff = !!target && !problem && count !== 0
  const showing = diff ? tab : 'overview'
  const chat = useReview((s) => s.chat)
  const diffComments = useMemo(() => (task.review?.comments ?? NO_COMMENTS).filter((c) => onDiff(c, material?.id)), [task.review, material?.id])
  const split = useRef<HTMLDivElement>(null)
  // The conversation stays beside the work while there's room, else waits behind its button and opens over the work.
  const chatPane = useNarrowPane(REVIEW_CHAT_PANE, split, PANE_ROOM.reviewChat, chat)
  const chatShown = chatPane.narrow ? chatPane.mode === 'peek' : chat
  // The changed files give way the same way, to the diff they sit beside.
  const body = useRef<HTMLDivElement>(null)
  const filesPane = useNarrowPane(REVIEW_FILES_PANE, body, PANE_ROOM.reviewFiles, true)
  const fileList = <ReviewFileList comments={diffComments} guide={task.review?.guide} />

  return (
    <div className="review">
      <IslandHeader
        className="review__header"
        title={
          <nav className="task-crumbs" aria-label="Breadcrumb">
            <button type="button" className="task-crumbs__link" onClick={() => useScop.getState().navigate({ kind: 'board' })}>
              {project.name}
            </button>
            <ChevronRight size={14} className="task-crumbs__sep" />
            {/* The crumbs and Esc are the review's way out; there's no separate close button. */}
            <button type="button" className="task-crumbs__link task-crumbs__key" onClick={() => useScop.getState().navigate({ kind: 'task', taskId: task.id })}>
              {taskKey(project, task)}
            </button>
            <span className="task-crumbs__title">{task.title}</span>
          </nav>
        }
        actions={
          <>
            <StopAgentButton task={task} kind="label" />
            <DiffPicker task={task} material={material} />
            {diff && (
              <Segmented
                id="review-tab"
                value={tab}
                onChange={showTab}
                options={[
                  { value: 'overview', label: 'Overview' },
                  { value: 'changes', label: count === undefined ? 'Changes' : `Changes · ${count.toLocaleString('en-US')}` },
                ]}
              />
            )}
            {showing === 'changes' && filesPane.narrow && (
              <Tooltip label={filesPane.mode === 'peek' ? 'Hide the files' : 'Show the files'} shortcut="f">
                <IconButton size="sm" icon={<FileDiff />} label="Files" active={filesPane.mode === 'peek'} data-peek-toggle={REVIEW_FILES_PANE} onClick={toggleFiles} />
              </Tooltip>
            )}
            {showing === 'changes' && <DiffOptions task={task} />}
            <Tooltip label={chatShown ? 'Hide the conversation' : 'Talk it through with the agent'} shortcut="t">
              <IconButton size="sm" icon={<MessageSquare />} label="Conversation" active={chatShown} data-peek-toggle={REVIEW_CHAT_PANE} onClick={toggleChat} />
            </Tooltip>
          </>
        }
      />
      <div ref={split} className="review__split">
        <Group orientation="horizontal" className="review__panels" id="review-split">
          <Panel id="review-work" minSize={420} className="review__work">
            {target && problem ? (
              <EmptyState icon={<GitCompareArrows />} title="Couldn’t read the changes">
                {problem}
              </EmptyState>
            ) : (
              <div className="review__stage">
                {/* Both tabs stay mounted and laid out: switching only repaints, and each keeps its scroll. */}
                <div className="review__pane" hidden={showing !== 'overview'}>
                  <ReviewOverview task={task} project={project} hasDiff={!!target && count !== 0} />
                </div>
                {target && (
                  <div ref={body} className="review__pane review__body" data-files={filesPane.mode} hidden={showing !== 'changes'}>
                    {filesPane.mode === 'split' && fileList}
                    {filesPane.mode === 'peek' && (
                      <Peek id={REVIEW_FILES_PANE} side="left" label="Changed files" className="review__files-peek">
                        {fileList}
                      </Peek>
                    )}
                    <div className="review-diff">
                      {count === 0 ? (
                        <EmptyState icon={<GitCompareArrows />} title="No changes yet">
                          {material
                            ? `${material.head} changes nothing on top of ${material.base}.`
                            : `Nothing differs from ${task.workspace.worktree?.base ?? 'the last commit'}. This updates as soon as the agent writes a file.`}
                        </EmptyState>
                      ) : (
                        <DiffPane task={task} target={target} />
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
            {!problem && <ReviewBar task={task} project={project} changed={material || count === undefined ? undefined : count > 0} />}
          </Panel>
          {chatPane.mode === 'split' && (
            <>
              <Splitter />
              <Panel id="review-chat" defaultSize={380} minSize={300} maxSize={640}>
                <ReviewChat task={task} project={project} />
              </Panel>
            </>
          )}
        </Group>
        {chatPane.mode === 'peek' && (
          <Peek id={REVIEW_CHAT_PANE} label="Conversation" className="review__chat-peek">
            <ReviewChat task={task} project={project} />
          </Peek>
        )}
      </div>
    </div>
  )
}

/**
 * How the diff reads, out of the way until wanted: unified or side by side (s),
 * and the agent's notes between the lines (e), or asking for them (⇧E).
 */
function DiffOptions({ task }: { task: Task }) {
  const anchor = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const layout = useReview((s) => s.layout)
  const notes = useReview((s) => s.notes)
  const guide = task.review?.guide
  const busy = isAgentBusy(task)
  const items: MenuItem<'layout' | 'notes' | 'explain'>[] = [
    layout === 'split'
      ? { value: 'layout', label: 'Unified view', icon: <Rows2 />, hint: <Shortcut binding="s" /> }
      : { value: 'layout', label: 'Side by side', icon: <Columns2 />, hint: <Shortcut binding="s" /> },
    guide
      ? { value: 'notes', label: notes ? 'Hide the agent’s notes' : 'Show the agent’s notes', icon: <Sparkles />, hint: <Shortcut binding="e" /> }
      : { value: 'explain', label: 'Ask the agent to explain', description: busy ? 'Once the agent is done working' : 'Notes on the hard parts, between the lines', icon: <Sparkles />, hint: <Shortcut binding="shift+e" /> },
  ]
  return (
    <>
      <Tooltip label="View options">
        <IconButton ref={anchor} size="sm" icon={<MoreHorizontal />} label="View options" active={open} onClick={() => setOpen(true)} />
      </Tooltip>
      <Menu
        open={open}
        onClose={() => setOpen(false)}
        anchor={anchor}
        placement="bottom-end"
        searchable={false}
        items={items}
        onSelect={(picked) => {
          if (picked === 'layout') toggleLayout()
          else if (picked === 'notes') toggleNotes()
          else if (!busy) explainDiff(task.id)
        }}
      />
    </>
  )
}

const ALL = 'all'

/** Which diff the review shows: the task's own, or one of the diffs the agent added as review materials. Hidden when there are none. */
function DiffPicker({ task, material }: { task: Task; material?: ReviewMaterial & { kind: 'diff' } }) {
  const anchor = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const materials = diffMaterialsOf(task)
  if (!materials.length) return null
  const items = [
    { value: ALL, label: 'All changes', description: 'Everything on the task’s branch' },
    ...materials.map((m) => ({ value: m.id, label: m.title, description: m.note ?? `${m.base} → ${m.head}` })),
  ]
  return (
    <>
      <Tooltip label="Which diff to show">
        <Button ref={anchor} size="sm" variant="ghost" className="review-diff-picker" icon={<GitCompareArrows />} onClick={() => setOpen(true)}>
          {material?.title ?? 'All changes'}
          <ChevronDown className="review-diff-picker__chevron" size={12} />
        </Button>
      </Tooltip>
      <Menu
        open={open}
        onClose={() => setOpen(false)}
        anchor={anchor}
        placement="bottom-end"
        searchable={false}
        items={items}
        selected={material?.id ?? ALL}
        onSelect={(picked) => openReview(task.id, picked === ALL ? undefined : picked)}
      />
    </>
  )
}

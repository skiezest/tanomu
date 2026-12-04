import { create } from 'zustand'
import type { ReviewChanges, FileDiff } from '@shared/review'
import type { ID, ReviewComment } from '@shared/types'
import type { LineCursor } from './lineCursor'
import { loadViewed } from './viewed'

/** One file's diff as the open review holds it. */
export interface LoadedFile {
  /** The ChangedFile signature this diff was loaded for; a new one means reload. */
  signature: string
  diff?: FileDiff
  loading: boolean
  error?: string
  /** Lines new since the previous load (diffChanges.lineKey), flashed once. */
  fresh?: Set<string>
  /** Bumps on every reload with fresh lines, so the flash replays. */
  generation: number
}

/** A comment being written: on a range of one side of a file, or editing an existing one. */
export interface Draft {
  path: string
  side: ReviewComment['side']
  startLine: number
  endLine: number
  text: string
  /** Set when editing a saved comment. */
  commentId?: ID
}

/** Lines being dragged over in the gutter, before the draft opens. */
export interface Selecting {
  path: string
  side: ReviewComment['side']
  anchorLine: number
  line: number
}

interface ReviewUiState {
  taskId?: ID
  /** Overview (the brief and the verdict) or Changes (the diff). */
  tab: 'overview' | 'changes'
  changes?: ReviewChanges
  files: Record<string, LoadedFile>
  /** The file j/k is on. */
  selectedPath?: string
  /** The hunk n/p is on, by file and index. */
  cursor?: { path: string; hunk: number }
  draft?: Draft
  selecting?: Selecting
  /** The focused line (↑/↓), which C comments on. */
  lineCursor?: LineCursor
  /** The diff material on screen, when it isn't the task's own diff: new comments belong to it. */
  material?: ID
  layout: 'unified' | 'split'
  /** Files folded by the user (generated ones start folded). */
  folded: Record<string, boolean>
  /** Folders closed in the file tree, by path. */
  closedFolders: Record<string, boolean>
  /** Files marked viewed, by path, at the signature they had then (see viewed.ts). */
  viewed: Record<string, string>
  /** Large files the user asked to load anyway. */
  forced: Record<string, boolean>
  /** Why the diff couldn't be read, if it couldn't. */
  problem?: string
  /** Epoch ms of the last live update, for the "Live" pulse. */
  updatedAt?: number
  /** The comment ] and [ last moved to. */
  lastComment?: ID
  /** The conversation with the agent beside the review (t), closed until asked for. Kept across reviews. */
  chat: boolean
  /** The agent's notes between the diff's lines (e). Kept across reviews. */
  notes: boolean
}

export const useReview = create<ReviewUiState>()(() => ({
  files: {},
  tab: 'overview',
  layout: 'unified',
  folded: {},
  closedFolders: {},
  viewed: {},
  forced: {},
  chat: false,
  notes: true,
}))

export const resetReview = (taskId?: ID, material?: ID) =>
  useReview.setState({
    taskId,
    material,
    tab: 'overview',
    changes: undefined,
    files: {},
    selectedPath: undefined,
    cursor: undefined,
    draft: undefined,
    selecting: undefined,
    lineCursor: undefined,
    folded: {},
    closedFolders: {},
    viewed: loadViewed(taskId),
    forced: {},
    problem: undefined,
    updatedAt: undefined,
    lastComment: undefined,
  })

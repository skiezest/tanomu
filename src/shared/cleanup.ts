import type { ID, StatusCategory } from './types'
import type { Snippet, SnippetBlock, SnippetItem } from './snippets'

/**
 * Disk clean-up: when the Mac runs low on space, Scop proposes what it can remove to free some,
 * mostly its own leftovers (finished tasks' worktrees, build output, the previous Scop build,
 * caches). Main scans and deletes (src/main/disk); this file holds the rules for what may be
 * offered, whether it starts ticked, and how the proposal reads as a snippet. Pure, tested in
 * cleanup.test.ts.
 *
 * The rules, in order of importance: nothing is removed without the user pressing Clean up;
 * anything with uncommitted or unmerged work, or that a running task or any process is using,
 * is never offered; safe items start ticked and doubtful ones unticked.
 */

export interface DiskSpace {
  /** Bytes the user can still write. */
  free: number
  total: number
}

export type SpaceLevel = 'ok' | 'low' | 'critical'

export interface SpaceReport {
  space: DiskSpace
  level: SpaceLevel
}

/** Where an item shows in the proposal. */
export type CleanupGroup = 'worktrees' | 'build' | 'scop' | 'caches'

export type CleanupKind = 'worktree' | 'build-output' | 'dependencies' | 'previous-app' | 'cache'

export interface CleanupItem {
  /** The absolute path: what Clean up removes, and how the user's pick comes back. */
  id: string
  kind: CleanupKind
  group: CleanupGroup
  label: string
  /** Why it's safe to remove, in a few words. */
  reason: string
  bytes: number
  /** Starts ticked. Doubtful items (would need a reinstall, belong to a task still open) start unticked. */
  safe: boolean
  /** A worktree's task, so its card can forget the folder once it's gone. */
  taskId?: ID
}

/** Why something wasn't offered, counted, so the proposal can say what it left alone. */
export type SkipReason = 'running' | 'in-use' | 'uncommitted' | 'unmerged' | 'unknown'

export interface CleanupProposal {
  space: DiskSpace
  items: CleanupItem[]
  skipped: Partial<Record<SkipReason, number>>
}

export interface CleanupResult {
  /** Bytes the removed items took. */
  freed: number
  space: DiskSpace
  removed: string[]
  failed: { id: string; label: string; message: string }[]
  /** Worktrees that are gone, by task, so the tasks stop pointing at them. */
  worktrees: { taskId: ID; path: string }[]
}

/* ───────── Space ───────── */

const GB = 1e9

/** Sizes the way Finder shows them: decimal units, one decimal under 100. */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB'
  const units = ['KB', 'MB', 'GB', 'TB']
  let value = bytes / 1000
  let unit = 0
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000
    unit++
  }
  const rounded = value < 100 && unit > 0 ? Math.round(value * 10) / 10 : Math.round(value)
  return `${rounded.toLocaleString('en-US')} ${units[unit]}`
}

/**
 * Low under 15 GB free, critical under 5 GB: by then builds and `npm install` in a worktree start
 * failing, and macOS itself warns soon after. Absolute, not a share: a worktree needs the same
 * gigabytes on a 4 TB disk as on a 256 GB one.
 */
export function spaceLevel({ free }: DiskSpace): SpaceLevel {
  if (free < 5 * GB) return 'critical'
  if (free < 15 * GB) return 'low'
  return 'ok'
}

/** The last notice the user saw, so Scop doesn't nag. */
export interface SpaceNotice {
  level: Exclude<SpaceLevel, 'ok'>
  at: number
}

const DAY = 86_400_000

/**
 * Whether to offer the clean-up now: the first time space runs low, again when it turns critical,
 * and otherwise at most once a day (twice for critical) while it stays low.
 */
export function shouldOfferCleanup(level: SpaceLevel, last: SpaceNotice | undefined, now: number): boolean {
  if (level === 'ok') return false
  if (!last) return true
  if (level === 'critical' && last.level === 'low') return true
  return now - last.at >= (level === 'critical' ? DAY / 2 : DAY)
}

/** What the low-space notice says. */
export function spaceNotice({ space, level }: SpaceReport): { title: string; body: string } {
  const left = formatBytes(space.free)
  return level === 'critical'
    ? { title: `Almost out of disk space: ${left} left`, body: 'Agents fail once the disk is full. Tanomu can clear its own leftovers.' }
    : { title: `Low on disk space: ${left} left`, body: 'Tanomu can clear finished tasks’ worktrees, build output and caches.' }
}

/** Claude Code, git, npm and the shell's ways of saying the disk is full. */
const DISK_FULL = /\bENOSPC\b|no space left on device|disk (?:is )?full|not enough (?:free )?(?:disk )?space|out of disk space/i
export const isDiskFull = (text: string): boolean => DISK_FULL.test(text)

/* ───────── What may be offered ───────── */

export interface WorktreeFacts {
  /** The task that made it, when Scop still has one. */
  task?: { key: string; title: string; category: StatusCategory }
  /** A Scop agent runs, waits or is queued on it. */
  running: boolean
  /** Some process (a terminal, a dev server, another agent) has its working folder inside. */
  inUse: boolean
  /** Uncommitted changes or untracked files. */
  dirty: boolean
  /** Commits not in `base`; undefined when that couldn't be told. */
  unmerged: boolean | undefined
  base: string
}

export type Verdict = { offer: false; why: SkipReason } | { offer: true; safe: boolean; reason: string }

const FINISHED: StatusCategory[] = ['done', 'canceled']
const CATEGORY_WORD: Record<StatusCategory, string> = {
  backlog: 'not started',
  todo: 'not started',
  active: 'in progress',
  input: 'waiting on you',
  review: 'in Review',
  done: 'done',
  canceled: 'canceled',
}

/**
 * Whether a task worktree may be offered. Work that exists only there (uncommitted, untracked or
 * unmerged) is never offered, nor a folder something is using. A finished task's starts ticked; an
 * open task's starts unticked, since its agent would set up a fresh one if it runs again.
 */
export function worktreeVerdict(facts: WorktreeFacts): Verdict {
  if (facts.running) return { offer: false, why: 'running' }
  if (facts.inUse) return { offer: false, why: 'in-use' }
  if (facts.dirty) return { offer: false, why: 'uncommitted' }
  if (facts.unmerged === undefined) return { offer: false, why: 'unknown' }
  if (facts.unmerged) return { offer: false, why: 'unmerged' }
  const merged = `branch merged into ${facts.base}, nothing uncommitted`
  if (!facts.task) return { offer: true, safe: true, reason: `No task uses it any more; ${merged}` }
  const state = CATEGORY_WORD[facts.task.category]
  if (FINISHED.includes(facts.task.category)) return { offer: true, safe: true, reason: `Task ${state}; ${merged}` }
  return { offer: true, safe: false, reason: `Task still ${state}; ${merged}. Its agent makes a fresh one if it runs again` }
}

/**
 * A worktree folder with no task left, named for people: "scop-scp-25-free-up-disk-space" reads
 * "SCP-25 · Free up disk space". Other names stay as they are.
 */
export function folderLabel(name: string): string {
  const match = /^scop-([a-z][a-z0-9]*)-(\d+)-(.+)$/i.exec(name)
  if (!match) return name
  const words = match[3].replace(/-+/g, ' ').trim()
  return `${match[1].toUpperCase()}-${match[2]} · ${words.charAt(0).toUpperCase()}${words.slice(1)}`
}

/** Folders builds and package managers make again, by name. Offered only when git ignores them and tracks nothing inside. */
export const BUILD_FOLDERS = ['out', 'dist', 'dist-team', 'release', 'build', '.next', '.turbo', '.vite', '.parcel-cache', '.build', 'DerivedData', 'target', 'coverage'] as const
/** Packaging output: nothing runs from it, so even the main checkout's starts ticked. */
const PACKAGED = new Set(['dist', 'dist-team', 'release'])

/** Smaller than this isn't worth a row. */
export const MIN_BYTES = 20e6

/**
 * A generated folder inside a task worktree or a project's own checkout. A worktree's build output
 * starts ticked; its own `node_modules` would need a reinstall, so it starts unticked. A project's
 * checkout keeps its `node_modules` (worktrees link to it), and only its packaging output starts ticked.
 */
export function generatedVerdict(name: string, where: 'worktree' | 'checkout'): { offer: false } | { offer: true; kind: CleanupKind; safe: boolean; reason: string } {
  if (name === 'node_modules') {
    if (where === 'checkout') return { offer: false }
    return { offer: true, kind: 'dependencies', safe: false, reason: 'Installed packages; the task needs them installed again before it runs' }
  }
  if (!(BUILD_FOLDERS as readonly string[]).includes(name)) return { offer: false }
  if (where === 'worktree') return { offer: true, kind: 'build-output', safe: true, reason: 'Build output git ignores; the next build makes it again' }
  const packaged = PACKAGED.has(name)
  return {
    offer: true,
    kind: 'build-output',
    safe: packaged,
    reason: packaged ? 'Built app bundles git ignores; the next build makes them again' : 'Build output git ignores; the next build makes it again, but a dev server may be using it',
  }
}

/** Biggest first within a group, safe ones before doubtful ones. */
export function sortItems(items: CleanupItem[]): CleanupItem[] {
  return [...items].sort((a, b) => GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group) || Number(b.safe) - Number(a.safe) || b.bytes - a.bytes)
}

/* ───────── The proposal as a snippet ───────── */

const GROUP_ORDER: CleanupGroup[] = ['worktrees', 'build', 'scop', 'caches']
const GROUP_TITLE: Record<CleanupGroup, string> = {
  worktrees: 'Task worktrees',
  build: 'Build output and packages',
  scop: 'Tanomu',
  caches: 'Caches',
}

/** Which item each checklist row is: `rows[block][row]` is an index into proposal.items. */
export type RowMap = Record<number, number[]>

const SKIP_WORDS: Record<SkipReason, (n: number) => string> = {
  uncommitted: (n) => `${n} with uncommitted changes`,
  unmerged: (n) => `${n} with commits not merged yet`,
  running: (n) => `${n} a running agent is using`,
  'in-use': (n) => `${n} open in another app or terminal`,
  unknown: (n) => `${n} Tanomu couldn’t check`,
}

/** "Not listed: 12 worktrees with commits not merged yet, 1 a running agent is using." */
export function skippedLine(skipped: CleanupProposal['skipped']): string | undefined {
  const parts = (Object.keys(SKIP_WORDS) as SkipReason[]).flatMap((why) => (skipped[why] ? [SKIP_WORDS[why](skipped[why]!)] : []))
  if (!parts.length) return undefined
  const total = Object.values(skipped).reduce((n, count) => n + (count ?? 0), 0)
  return `Left alone: ${total === 1 ? '1 worktree' : `${total} worktrees`} (${parts.join(', ')}).`
}

/** The checklist blocks with the rows each one maps to. */
function groups(proposal: CleanupProposal): { blocks: SnippetBlock[]; rows: RowMap } {
  const blocks: SnippetBlock[] = []
  const rows: RowMap = {}
  for (const group of GROUP_ORDER) {
    const members = proposal.items.flatMap((item, index) => (item.group === group ? [index] : []))
    if (!members.length) continue
    const items: SnippetItem[] = members.map((index) => {
      const item = proposal.items[index]
      return { id: item.id, label: item.label, detail: item.reason, meta: formatBytes(item.bytes) }
    })
    rows[blocks.length] = members
    blocks.push({
      type: 'checklist',
      title: GROUP_TITLE[group],
      items,
      checked: members.flatMap((index, row) => (proposal.items[index].safe ? [row] : [])),
    })
  }
  return { blocks, rows }
}

/** What the ticked items take, in bytes. */
export function selectedBytes(proposal: CleanupProposal, rows: RowMap, picks: Record<string, number[]>): number {
  return pickedItems(proposal, rows, picks).reduce((sum, item) => sum + item.bytes, 0)
}

/** The items the ticks stand for. */
export function pickedItems(proposal: CleanupProposal, rows: RowMap, picks: Record<string, number[]>): CleanupItem[] {
  return Object.entries(rows).flatMap(([block, members]) => (picks[block] ?? []).flatMap((row) => (members[row] === undefined ? [] : [proposal.items[members[row]]])))
}

export const CLEAN_ACTION = 'clean-up'

/**
 * The proposal drawn with the snippet kit: what's free, what the ticks would free (`selected`,
 * updated as the user ticks), a checklist per group with each item's size and why it's safe,
 * and a Clean up button that names the total.
 */
export function proposalSnippet(proposal: CleanupProposal, selected?: number): { snippet: Snippet; rows: RowMap } {
  const { blocks: lists, rows } = groups(proposal)
  const ticked = selected ?? proposal.items.reduce((sum, item) => sum + (item.safe ? item.bytes : 0), 0)
  const stats: SnippetBlock = {
    type: 'stats',
    items: [
      { label: 'Free now', value: formatBytes(proposal.space.free), detail: `of ${formatBytes(proposal.space.total)}` },
      { label: 'Selected', value: ticked > 0 ? formatBytes(ticked) : 'Nothing' },
      { label: 'Free after', value: formatBytes(proposal.space.free + ticked) },
    ],
  }
  const skipped = skippedLine(proposal.skipped)
  const offset = 1
  const shifted: RowMap = Object.fromEntries(Object.entries(rows).map(([block, members]) => [Number(block) + offset, members]))
  const blocks: SnippetBlock[] = [stats, ...lists]
  if (skipped) blocks.push({ type: 'callout', tone: 'neutral', markdown: `${skipped} Work that isn’t merged, and anything a running task uses, is never offered.` })
  return {
    snippet: {
      title: 'Free up disk space',
      blocks,
      actions: [
        { label: ticked > 0 ? `Clean up ${formatBytes(ticked)}` : 'Clean up', id: CLEAN_ACTION, style: 'danger' },
        { label: 'Not now', style: 'secondary' },
      ],
    },
    rows: shifted,
  }
}

/** Nothing to offer: what was looked at, and what was left alone. */
export function emptySnippet(proposal: CleanupProposal): Snippet {
  const skipped = skippedLine(proposal.skipped)
  return {
    title: 'Nothing to clean up',
    blocks: [
      { type: 'stats', items: [{ label: 'Free now', value: formatBytes(proposal.space.free), detail: `of ${formatBytes(proposal.space.total)}` }] },
      {
        type: 'callout',
        tone: 'neutral',
        markdown: `Tanomu found no finished worktrees, build output or caches it can safely remove.${skipped ? ` ${skipped}` : ''} Merging or closing finished tasks lets Tanomu clear their worktrees next time.`,
      },
    ],
    actions: [{ label: 'Done', style: 'primary' }],
  }
}

/** After cleaning: how much was freed, what's free now, and anything that couldn't go. */
export function resultSnippet(result: CleanupResult): Snippet {
  const blocks: SnippetBlock[] = [
    {
      type: 'stats',
      items: [
        { label: 'Freed', value: formatBytes(result.freed), detail: `${result.removed.length} ${result.removed.length === 1 ? 'item' : 'items'} removed` },
        { label: 'Free now', value: formatBytes(result.space.free), detail: `of ${formatBytes(result.space.total)}` },
      ],
    },
  ]
  if (result.failed.length) {
    blocks.push({ type: 'callout', tone: 'warning', markdown: `${result.failed.length === 1 ? '1 item was' : `${result.failed.length} items were`} left in place.` })
    blocks.push({ type: 'table', columns: ['Item', 'Why'], rows: result.failed.map((f) => [f.label, f.message]) })
  }
  return { title: result.removed.length ? `Freed ${formatBytes(result.freed)}` : 'Nothing was removed', blocks, actions: [{ label: 'Done', style: 'primary' }] }
}

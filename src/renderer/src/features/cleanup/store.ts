import { create } from 'zustand'
import { formatBytes, type CleanupItem, type CleanupProposal, type CleanupResult, type SpaceNotice } from '@shared/cleanup'
import { toast } from '@/ds'
import { bridge } from '@/bridge'
import { useScop } from '@/state/store'
import { newId, now } from '@/state/ids'

/** `g s` opens the clean-up from anywhere (go to storage). */
export const CLEANUP_BINDING = 'g s'

export type CleanupPhase =
  | { kind: 'scanning' }
  | { kind: 'ready'; proposal: CleanupProposal; scan: number }
  | { kind: 'cleaning'; items: CleanupItem[] }
  | { kind: 'done'; result: CleanupResult }
  | { kind: 'failed'; message: string }

/** The clean-up dialog: open or not, and where it is. Each opening looks again. */
export const useCleanup = create<{ open: boolean; phase: CleanupPhase }>(() => ({ open: false, phase: { kind: 'scanning' } }))

let scans = 0
const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

/** Opens the clean-up and looks for what can go. A clean-up under way keeps going and stays on screen. */
export function openCleanup(): void {
  const { phase, open } = useCleanup.getState()
  if (phase.kind === 'cleaning' || (open && phase.kind === 'scanning')) {
    useCleanup.setState({ open: true })
    return
  }
  const scan = ++scans
  useCleanup.setState({ open: true, phase: { kind: 'scanning' } })
  bridge.disk.scan().then(
    (proposal) => scan === scans && useCleanup.setState({ phase: { kind: 'ready', proposal, scan } }),
    (error: unknown) => scan === scans && useCleanup.setState({ phase: { kind: 'failed', message: message(error) } }),
  )
}

export function closeCleanup(): void {
  useCleanup.setState({ open: false })
  // A scan nobody waits for anymore: its answer is dropped.
  if (useCleanup.getState().phase.kind === 'scanning') scans++
}

/**
 * Removes the ticked items: main checks each one again first and leaves any that stopped being
 * safe. Tasks whose worktree went stop pointing at it (their agent makes a fresh one if it runs
 * again), and say so in their thread.
 */
export async function cleanUp(items: CleanupItem[]): Promise<void> {
  if (!items.length || useCleanup.getState().phase.kind === 'cleaning') return
  useCleanup.setState({ phase: { kind: 'cleaning', items } })
  let result: CleanupResult
  try {
    result = await bridge.disk.clean(items.map((item) => item.id))
  } catch (error) {
    useCleanup.setState({ phase: { kind: 'failed', message: message(error) } })
    return
  }
  const store = useScop.getState()
  for (const { taskId, path } of result.worktrees) {
    const task = store.tasks.find((t) => t.id === taskId)
    if (!task || task.workspace.worktree?.path !== path) continue
    store.updateTask(taskId, { workspace: { ...task.workspace, worktree: undefined } })
    store.appendEntry(taskId, { kind: 'event', id: newId(), createdAt: now(), text: `Removed the worktree \`${task.workspace.worktree.branch}\` to free disk space; the branch is kept`, tone: 'neutral' })
  }
  useCleanup.setState({ phase: { kind: 'done', result } })
  // Closed while it ran: say how it went anyway.
  if (!useCleanup.getState().open && result.removed.length) toast({ title: `Freed ${formatBytes(result.freed)}`, body: `${formatBytes(result.space.free)} free now.` })
}

/* ───────── The last low-space notice, kept across restarts so Scop doesn't nag ───────── */

const NOTICE_KEY = 'scop.disk.notice'

export function lastSpaceNotice(): SpaceNotice | undefined {
  try {
    const raw = JSON.parse(localStorage.getItem(NOTICE_KEY) ?? 'null') as SpaceNotice | null
    return raw && (raw.level === 'low' || raw.level === 'critical') && typeof raw.at === 'number' ? raw : undefined
  } catch {
    return undefined
  }
}

export function rememberSpaceNotice(notice: SpaceNotice): void {
  try {
    localStorage.setItem(NOTICE_KEY, JSON.stringify(notice))
  } catch {
    // Private mode or full storage: the notice may come again sooner, nothing worse.
  }
}

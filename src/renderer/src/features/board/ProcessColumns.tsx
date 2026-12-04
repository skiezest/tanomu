import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Check, ListChecks, RotateCw, X } from '@/ds/icons'
import { openSuggestions, withCheckpoints, type ColumnSuggestion } from '@shared/process'
import type { ID, Project, Status } from '@shared/types'
import { bridge } from '@/bridge'
import { Button, Dialog, DialogBody, DialogFooter, DialogHeader, IconButton, cx, ease, toast } from '@/ds'
import { newId } from '@/state/ids'
import { useScop } from '@/state/store'
import { isDemo } from '@/features/demo'
import './ProcessColumns.css'

const trim = (path: string) => path.replace(/\/+$/, '')
const repoName = (path: string) => trim(path).split('/').pop() ?? path

/** One scan per codebase per session; the main process caches across launches until the process files change. */
const scans = new Map<string, Promise<ColumnSuggestion[]>>()

function scan(repo: string, statuses: readonly Status[], refresh = false): Promise<ColumnSuggestion[]> {
  let pending = refresh ? undefined : scans.get(repo)
  if (!pending) {
    pending = bridge.maps.processColumns(repo, statuses.map(({ name, instructions }) => ({ name, instructions })), refresh)
    pending.catch(() => scans.delete(repo))
    scans.set(repo, pending)
  }
  return pending
}

type ScanState = { state: 'idle' | 'scanning' | 'failed'; suggestions: ColumnSuggestion[]; error?: string }

/** The codebase's process steps the board doesn't have yet. The demo's boards are already laid out, so it never asks. */
function useProcessSuggestions(project: Project): ScanState & { rescan: () => void } {
  const repo = !isDemo && project.repoPath && trim(project.repoPath)
  const [scanState, setScanState] = useState<ScanState>({ state: 'idle', suggestions: [] })
  const [round, setRound] = useState(0)

  useEffect(() => {
    if (!repo) return setScanState({ state: 'idle', suggestions: [] })
    let live = true
    setScanState((s) => ({ ...s, state: 'scanning' }))
    scan(repo, useScop.getState().projects.find((p) => p.id === project.id)?.statuses ?? [], round > 0).then(
      (suggestions) => live && setScanState({ state: 'idle', suggestions }),
      (error: Error) => live && setScanState({ state: 'failed', suggestions: [], error: error.message }),
    )
    return () => {
      live = false
    }
  }, [repo, project.id, round])

  const open = openSuggestions(scanState.suggestions, project.statuses, project.dismissedColumns)
  return { ...scanState, suggestions: open, rescan: () => setRound((r) => r + 1) }
}

/** Adds steps as checkpoint columns after the last agent column, in process order. */
function addColumns(projectId: ID, steps: readonly ColumnSuggestion[]): Status[] {
  const { projects, updateProject } = useScop.getState()
  const project = projects.find((p) => p.id === projectId)
  if (!project || steps.length === 0) return []
  const added: Status[] = steps.map((step) => ({ id: newId(), name: step.name, category: 'active', color: 'yellow', instructions: step.instructions }))
  updateProject(projectId, { statuses: withCheckpoints(project.statuses, added) })
  return added
}

function dismiss(projectId: ID, steps: readonly ColumnSuggestion[]) {
  const { projects, updateProject } = useScop.getState()
  const project = projects.find((p) => p.id === projectId)
  if (!project || steps.length === 0) return
  updateProject(projectId, { dismissedColumns: [...(project.dismissedColumns ?? []), ...steps.map((s) => s.name)] })
}

/**
 * The codebase's own process (its skills and AGENTS.md / CLAUDE.md), offered as
 * checkpoint columns above the board: review and add them in one click, or turn
 * them down. Scop never adds columns by itself.
 */
export function ProcessColumns({ project }: { project: Project }) {
  const { suggestions } = useProcessSuggestions(project)
  const [reviewing, setReviewing] = useState(false)
  const repo = project.repoPath ? repoName(project.repoPath) : ''

  const show = suggestions.length > 0
  return (
    <>
      <AnimatePresence initial={false}>
        {show && (
          <motion.div
            key="process-banner"
            className="process-banner"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2, ease: ease.out }}
          >
            <div className="process-banner__inner">
              <ListChecks size={14} className="process-banner__icon" />
              <span className="process-banner__text">
                <strong>{count(suggestions.length, 'step')}</strong> from the {repo} process {suggestions.length === 1 ? 'isn’t' : 'aren’t'} on the board:{' '}
                <span className="process-banner__names">{suggestions.map((s) => s.name).join(' · ')}</span>
              </span>
              <Button size="sm" variant="ghost" onClick={() => setReviewing(true)}>
                Review
              </Button>
              <Button size="sm" variant="primary" icon={<Check />} onClick={() => addColumns(project.id, suggestions)}>
                Add {suggestions.length === 1 ? 'column' : 'all'}
              </Button>
              <IconButton size="sm" label="Not now" icon={<X />} onClick={() => dismiss(project.id, suggestions)} />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      <ReviewDialog open={reviewing} onClose={() => setReviewing(false)} project={project} suggestions={suggestions} repo={repo} />
    </>
  )
}

function ReviewDialog({ open, onClose, project, suggestions, repo }: { open: boolean; onClose: () => void; project: Project; suggestions: ColumnSuggestion[]; repo: string }) {
  const [skipped, setSkipped] = useState<Set<string>>(new Set())
  const chosen = suggestions.filter((s) => !skipped.has(s.name))
  const toggle = (name: string) =>
    setSkipped((current) => {
      const next = new Set(current)
      if (!next.delete(name)) next.add(name)
      return next
    })

  const add = () => {
    addColumns(project.id, chosen)
    dismiss(
      project.id,
      suggestions.filter((s) => skipped.has(s.name)),
    )
    onClose()
  }

  return (
    <Dialog open={open} onClose={onClose} label="Steps from the codebase's process" size="lg">
      <DialogHeader>
        <div className="process-review__header">
          <div className="process-review__title">Steps from the {repo} process</div>
          <p className="process-review__lede">
            Each step becomes an agent column with instructions. When an agent finishes, its task stops at each of these in order, and the agent does what the column asks
            before the task reaches Review.
          </p>
        </div>
      </DialogHeader>
      <DialogBody>
        <ol className="process-review__list">
          {suggestions.map((step, index) => {
            const on = !skipped.has(step.name)
            return (
              <li key={step.name} className={cx('process-step', !on && 'process-step--off')}>
                <button type="button" role="checkbox" aria-checked={on} aria-label={`Add ${step.name}`} className="process-step__check" onClick={() => toggle(step.name)}>
                  {on && <Check size={12} />}
                </button>
                <div className="process-step__body">
                  <div className="process-step__head">
                    <span className="process-step__index">{index + 1}</span>
                    <span className="process-step__name">{step.name}</span>
                  </div>
                  {step.why && <p className="process-step__why">{step.why}</p>}
                  <pre className="process-step__instructions">{step.instructions}</pre>
                  {step.sources.length > 0 && <div className="process-step__sources">{step.sources.join(' · ')}</div>}
                </div>
              </li>
            )
          })}
        </ol>
      </DialogBody>
      <DialogFooter>
        <Button variant="ghost" onClick={onClose}>
          Not now
        </Button>
        <Button variant="primary" icon={<Check />} disabled={chosen.length === 0} onClick={add}>
          Add {count(chosen.length, 'column')}
        </Button>
      </DialogFooter>
    </Dialog>
  )
}

/** "Scan again" for Settings: reads the process files again, ignoring the cache. */
export function RescanProcess({ project }: { project: Project }) {
  const [busy, setBusy] = useState(false)
  if (!project.repoPath) return null
  const run = () => {
    setBusy(true)
    const repo = trim(project.repoPath!)
    void scan(repo, project.statuses, true)
      .then((found) => {
        const open = openSuggestions(found, project.statuses)
        if (open.length) useScop.getState().updateProject(project.id, { dismissedColumns: (project.dismissedColumns ?? []).filter((name) => !open.some((s) => s.name === name)) })
        toast({ title: open.length ? `Found ${count(open.length, 'step')} not on the board` : 'The board already has every step', icon: <ListChecks size={16} /> })
      })
      .catch((error: Error) => toast({ title: 'Couldn’t read the process', body: error.message }))
      .finally(() => setBusy(false))
  }
  return (
    <Button variant="secondary" icon={<RotateCw className={cx(busy && 'process-spin')} />} disabled={busy} onClick={run}>
      {busy ? 'Reading…' : 'Scan again'}
    </Button>
  )
}

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`

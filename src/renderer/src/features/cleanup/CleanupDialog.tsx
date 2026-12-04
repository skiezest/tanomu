import { useEffect, useMemo, useRef } from 'react'
import { CLEAN_ACTION, emptySnippet, formatBytes, pickedItems, proposalSnippet, resultSnippet, selectedBytes, type CleanupProposal } from '@shared/cleanup'
import { Button, Dialog, Morph, Spinner } from '@/ds'
import { AlertCircle } from '@/ds/icons'
import { SnippetView, usePicks } from '@/features/snippets'
import { cleanUp, closeCleanup, openCleanup, useCleanup } from './store'
import './Cleanup.css'

/**
 * The clean-up: what Scop can remove to free disk space, built from the snippet kit so it reads
 * like the rest of the app. Each item says its size and why it's safe; safe ones start ticked,
 * doubtful ones unticked; the total updates as you tick; nothing goes until you press Clean up.
 */
export function CleanupDialog() {
  const open = useCleanup((s) => s.open)
  const phase = useCleanup((s) => s.phase)
  return (
    <Dialog open={open} onClose={closeCleanup} label="Free up disk space" size="md">
      <div className="cleanup">
        {phase.kind === 'scanning' && <Pending title="Free up disk space" text="Looking for what Tanomu can remove…" detail="Finished tasks’ worktrees, build output, the previous Tanomu build, caches" onCancel={closeCleanup} />}
        {phase.kind === 'ready' && (phase.proposal.items.length ? <Proposal proposal={phase.proposal} scan={phase.scan} /> : <SnippetView snippet={emptySnippet(phase.proposal)} draftKey="disk-cleanup-empty" onAnswer={closeCleanup} />)}
        {phase.kind === 'cleaning' && (
          <Pending
            title="Cleaning up"
            text={`Removing ${phase.items.length === 1 ? '1 item' : `${phase.items.length} items`}, ${formatBytes(phase.items.reduce((sum, item) => sum + item.bytes, 0))}…`}
            detail="Each one is checked again first; anything that changed stays"
          />
        )}
        {phase.kind === 'done' && <SnippetView snippet={resultSnippet(phase.result)} draftKey="disk-cleanup-done" onAnswer={closeCleanup} />}
        {phase.kind === 'failed' && <Failed message={phase.message} />}
      </div>
    </Dialog>
  )
}

function Proposal({ proposal, scan }: { proposal: CleanupProposal; scan: number }) {
  const key = `disk-cleanup-${scan}`
  const base = useMemo(() => proposalSnippet(proposal), [proposal])
  const picks = usePicks(key, base.snippet)
  const selected = selectedBytes(proposal, base.rows, picks)
  // The same snippet with the total the ticks add up to: in the stats and on the button.
  const { snippet } = useMemo(() => proposalSnippet(proposal, selected), [proposal, selected])
  const ref = useRef<HTMLDivElement>(null)

  // Start on the first box, so Space ticks and Tab walks the list; ⌘↵ presses Clean up.
  useEffect(() => {
    ref.current?.querySelector<HTMLInputElement>('input[type="checkbox"]')?.focus({ preventScroll: true })
  }, [scan])

  return (
    <div ref={ref} className="cleanup__proposal">
      <SnippetView
        snippet={snippet}
        draftKey={key}
        onAnswer={(action, ticked) => {
          if (snippet.actions[action]?.id === CLEAN_ACTION) void cleanUp(pickedItems(proposal, base.rows, ticked))
          else closeCleanup()
        }}
      />
    </div>
  )
}

/** Looking, or removing: the same frame as the snippet, with what's happening. */
function Pending({ title, text, detail, onCancel }: { title: string; text: string; detail: string; onCancel?: () => void }) {
  return (
    <section className="cleanup-pending" aria-busy aria-label={title}>
      <h3 className="cleanup-pending__title">{title}</h3>
      <div className="cleanup-pending__body" aria-live="polite">
        <Spinner size={14} />
        <div className="cleanup-pending__text">
          <Morph>{text}</Morph>
          <span className="cleanup-pending__detail">{detail}</span>
        </div>
      </div>
      <div className="cleanup-pending__rows" aria-hidden>
        <span />
        <span />
        <span />
      </div>
      {onCancel && (
        <footer className="cleanup-pending__foot">
          <Button size="sm" variant="secondary" onClick={onCancel}>
            Not now
          </Button>
        </footer>
      )}
    </section>
  )
}

function Failed({ message }: { message: string }) {
  return (
    <section className="cleanup-pending" aria-label="Couldn’t look for what to clean up">
      <h3 className="cleanup-pending__title">Couldn’t finish the clean-up</h3>
      <div className="cleanup-pending__body cleanup-pending__body--failed" role="alert">
        <AlertCircle size={14} />
        <div className="cleanup-pending__text">{message}</div>
      </div>
      <footer className="cleanup-pending__foot">
        <Button size="sm" variant="secondary" onClick={closeCleanup}>
          Close
        </Button>
        <Button size="sm" variant="primary" onClick={openCleanup}>
          Look again
        </Button>
      </footer>
    </section>
  )
}

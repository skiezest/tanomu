import { useEffect, useRef, useState } from 'react'
import { REPEAT_CHOICES, describeChanges, filesOfSetup, sameSetups, setupChanges, type Eval } from '@shared/evals'
import { isEffort } from '@shared/effort'
import type { ID } from '@shared/types'
import { GitCompareArrows, MoreHorizontal, Play, Square, Trash2 } from '@/ds/icons'
import { Button, IconButton, Island, Menu, Segmented, Tooltip } from '@/ds'
import { useScop } from '@/state/store'
import { ModelPicker } from '@/features/board/ModelPicker'
import { useProjectFiles } from '@/features/maps/useMapFiles'
import { cannotRun, deleteEval, runEval, runningRun, stopEval, updateEval } from './actions'
import { RUN_EVAL_BINDING, STOP_EVAL_BINDING } from './bindings'
import { Results } from './Results'
import { Section } from './Section'
import { SetupCard } from './SetupCard'
import { TestsEditor } from './TestsEditor'
import './EvalView.css'

/**
 * An eval: two setups of the project's maps and skills, the tests they're tried on, and the results side by side.
 * One scrolling page, read top to bottom the way it's used: what differs, what's asked, how each did.
 */
export function EvalView({ projectId, evaluation }: { projectId: ID; evaluation: Eval }) {
  return (
    <Island as="main" className="eval">
      <EvalHeader projectId={projectId} evaluation={evaluation} />
      <div className="eval__scroll">
        <div className="eval__page">
          <NameField value={evaluation.name} onChange={(name) => updateEval(projectId, evaluation.id, (e) => ({ ...e, name }))} />
          <Section title="Setups" hint="What each agent gets: some of this project’s maps and skills, as they are now or frozen as they were.">
            <div className="eval__setups">
              <SetupCard projectId={projectId} evaluation={evaluation} index={0} />
              <SetupCard projectId={projectId} evaluation={evaluation} index={1} />
            </div>
            <Difference projectId={projectId} evaluation={evaluation} />
          </Section>
          <Section title="Tests" hint="What each agent is asked, and what a good answer must do. A judge checks every answer against the list.">
            <TestsEditor projectId={projectId} evaluation={evaluation} />
          </Section>
          <Results projectId={projectId} evaluation={evaluation} />
        </div>
      </div>
    </Island>
  )
}

/** How the eval runs (model, runs per test), Run or Stop, and its … menu, at the pane's top right like a note's tabs. */
function EvalHeader({ projectId, evaluation }: { projectId: ID; evaluation: Eval }) {
  const settings = useScop((s) => s.settings)
  const running = runningRun(evaluation)
  const blocked = cannotRun(evaluation)
  const more = useRef<HTMLButtonElement>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const update = (fn: (e: Eval) => Eval) => updateEval(projectId, evaluation.id, fn)

  return (
    <header className="eval__header">
      <span className="eval__kind">
        <GitCompareArrows aria-hidden />
        Eval
      </span>
      <div className="eval__controls">
        <ModelPicker
          provider="claude"
          fallback={settings.model}
          value={evaluation.model}
          subject="this eval’s agents"
          onChange={(model) => update((e) => ({ ...e, model }))}
          effort={{ value: evaluation.effort, fallback: settings.effort, onChange: (picked) => update((e) => ({ ...e, effort: isEffort(picked) ? picked : undefined })) }}
        />
        <Segmented
          id={`eval-repeats-${evaluation.id}`}
          label="Runs per test"
          value={String(evaluation.repeats)}
          onChange={(value) => update((e) => ({ ...e, repeats: Number(value) }))}
          options={REPEAT_CHOICES.map((n) => ({
            value: String(n),
            label: `${n}×`,
            tooltip: n === 1 ? 'Each test runs once on each setup' : `Each test runs ${n} times on each setup: a difference is easier to trust`,
          }))}
        />
        {running ? (
          <Tooltip label="Stop the run" shortcut={STOP_EVAL_BINDING}>
            <Button variant="secondary" size="sm" icon={<Square />} onClick={() => stopEval(projectId, evaluation.id)}>
              Stop
            </Button>
          </Tooltip>
        ) : (
          <Tooltip label={blocked ?? 'Run every test on both setups'} shortcut={blocked ? undefined : RUN_EVAL_BINDING}>
            <Button variant="primary" size="sm" icon={<Play />} aria-disabled={!!blocked} data-blocked={blocked ? true : undefined} onClick={() => void runEval(projectId, evaluation.id)}>
              Run
            </Button>
          </Tooltip>
        )}
        <IconButton ref={more} size="sm" label="More" icon={<MoreHorizontal />} onClick={() => setMenuOpen(true)} />
        <Menu
          open={menuOpen}
          onClose={() => setMenuOpen(false)}
          anchor={more}
          placement="bottom-end"
          items={[{ value: 'delete', label: 'Delete eval', icon: <Trash2 /> }]}
          onSelect={() => deleteEval(projectId, evaluation.id)}
        />
      </div>
    </header>
  )
}

/** The eval's name, the page's title, edited in place like a note's. Empty on blur puts the old name back. */
function NameField({ value, onChange }: { value: string; onChange: (name: string) => void }) {
  const [draft, setDraft] = useState(value)
  useEffect(() => setDraft(value), [value])
  const commit = () => {
    const name = draft.trim()
    if (name && name !== value) onChange(name)
    else setDraft(value)
  }
  return (
    <input
      className="eval__name"
      aria-label="Eval name"
      value={draft}
      spellCheck={false}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur()
        if (event.key === 'Escape') {
          setDraft(value)
          requestAnimationFrame(() => (event.target as HTMLInputElement).blur())
        }
      }}
    />
  )
}

/** What B holds that A doesn't, from the maps as they are now; with no difference, how to make one. */
function Difference({ projectId, evaluation }: { projectId: ID; evaluation: Eval }) {
  const maps = useScop((s) => s.projects.find((p) => p.id === projectId)?.maps) ?? NO_MAPS
  const files = useProjectFiles(maps)
  const sources = maps.map((map) => ({ id: map.id, name: map.name, kind: map.kind, files: files[map.id] ?? [] }))
  const changes = setupChanges(filesOfSetup(evaluation.setups[0], sources), filesOfSetup(evaluation.setups[1], sources))
  const same = sameSetups(changes)
  return (
    <p className="eval__difference" data-same={same || undefined}>
      {same ? 'Both setups hold the same files. Freeze A, then edit a note or a skill, and B will run with your edit. Or leave a file out of one of them.' : describeChanges(changes)}
    </p>
  )
}

const NO_MAPS: never[] = []

import { useRef, useState } from 'react'
import { motion } from 'motion/react'
import type { Eval } from '@shared/evals'
import type { ID } from '@shared/types'
import { GitCompareArrows, MoreHorizontal, Plus, Trash2 } from '@/ds/icons'
import { Menu, Spinner, spring } from '@/ds'
import { useScop } from '@/state/store'
import { createEval, deleteEval, evalsOf, runningRun } from './actions'

/**
 * The maps sidebar's second section: the project's evals, which compare two setups of its maps and skills, and a way
 * to start one. An eval sits beside the maps rather than in a page of its own: it is about them.
 */
export function EvalsSection({ projectId, currentId }: { projectId: ID; currentId?: ID }) {
  const evals = useScop((s) => evalsOf(s.projects.find((p) => p.id === projectId)))
  return (
    <div className="sidebar__section evals-section" aria-label="Evals">
      <div className="sidebar__heading">Evals</div>
      {evals.map((evaluation) => (
        <EvalRow key={evaluation.id} projectId={projectId} evaluation={evaluation} current={evaluation.id === currentId} />
      ))}
      <button className="sidebar__item" data-quiet onClick={() => createEval(projectId)}>
        <span className="sidebar__item-icon">
          <Plus />
        </span>
        <span className="sidebar__item-label">New eval</span>
      </button>
    </div>
  )
}

/** An eval in the list: opens it; right-click or its … button deletes it. A spinner while it runs. */
function EvalRow({ projectId, evaluation, current }: { projectId: ID; evaluation: Eval; current: boolean }) {
  const navigate = useScop((s) => s.navigate)
  const rowRef = useRef<HTMLDivElement>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const running = !!runningRun(evaluation)

  return (
    <div
      ref={rowRef}
      className="maps-sidebar__row"
      data-menu={menuOpen || undefined}
      onContextMenu={(event) => {
        event.preventDefault()
        setMenuOpen(true)
      }}
    >
      <button className="sidebar__item" aria-current={current} onClick={() => navigate({ kind: 'maps', evalId: evaluation.id })}>
        {current && <motion.span layoutId="sidebar-selection" className="sidebar__selection" transition={spring.layout} />}
        <span className="sidebar__item-icon">
          <GitCompareArrows />
        </span>
        <span className="sidebar__item-label">{evaluation.name}</span>
        {running && (
          <span className="evals-section__running" aria-label="Running">
            <Spinner size={12} />
          </span>
        )}
      </button>
      <button className="maps-sidebar__more" aria-label={`${evaluation.name} actions`} tabIndex={-1} onClick={() => setMenuOpen(true)}>
        <MoreHorizontal />
      </button>
      <Menu
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        anchor={rowRef}
        placement="bottom-end"
        items={[{ value: 'delete', label: 'Delete eval', icon: <Trash2 /> }]}
        onSelect={() => deleteEval(projectId, evaluation.id)}
      />
    </div>
  )
}

import { useRef } from 'react'
import type { Eval, EvalTest } from '@shared/evals'
import type { ID } from '@shared/types'
import { CheckCircle2, Plus, X } from '@/ds/icons'
import { Button, IconButton, TextArea } from '@/ds'
import { newId } from '@/state/ids'
import { updateEval } from './actions'

/**
 * The tests: for each, what to ask and what a good answer must do, one check a line. Return in a check adds the next
 * one; Backspace in an empty one removes it. Edits apply as you type; a run keeps the tests as they were when it began.
 */
export function TestsEditor({ projectId, evaluation }: { projectId: ID; evaluation: Eval }) {
  const list = useRef<HTMLOListElement>(null)
  const setTests = (fn: (tests: EvalTest[]) => EvalTest[]) => updateEval(projectId, evaluation.id, (e) => ({ ...e, tests: fn(e.tests) }))
  const setTest = (id: ID, fn: (test: EvalTest) => EvalTest) => setTests((tests) => tests.map((t) => (t.id === id ? fn(t) : t)))
  /** Focuses a field once React has drawn it. */
  const focus = (selector: string) => requestAnimationFrame(() => list.current?.querySelector<HTMLElement>(selector)?.focus())

  return (
    <div className="eval-tests">
      <ol ref={list} className="eval-tests__list">
        {evaluation.tests.map((test, number) => (
          <li key={test.id} className="eval-test-edit" data-test={test.id}>
            <span className="eval-test-edit__number">{number + 1}</span>
            <div className="eval-test-edit__body">
              <TextArea
                bare
                className="eval-test-edit__prompt"
                aria-label={`Test ${number + 1}: what to ask`}
                placeholder="What to ask the agent, the way a person would ask it"
                rows={1}
                value={test.prompt}
                onChange={(event) => setTest(test.id, (t) => ({ ...t, prompt: event.target.value }))}
              />
              <div className="eval-test-edit__label">A good answer</div>
              <ul className="eval-test-edit__criteria">
                {test.criteria.map((criterion, i) => (
                  <li key={i} className="eval-criterion">
                    <CheckCircle2 className="eval-criterion__icon" aria-hidden />
                    <input
                      className="eval-criterion__input"
                      data-criterion={`${test.id}:${i}`}
                      aria-label={`Test ${number + 1}, check ${i + 1}`}
                      placeholder={i === 0 ? 'Something it must do, like “Lists each change as its own bullet”' : 'Another check'}
                      value={criterion}
                      onChange={(event) => setTest(test.id, (t) => ({ ...t, criteria: t.criteria.map((c, j) => (j === i ? event.target.value : c)) }))}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' && !event.metaKey && !event.ctrlKey) {
                          event.preventDefault()
                          setTest(test.id, (t) => ({ ...t, criteria: [...t.criteria.slice(0, i + 1), '', ...t.criteria.slice(i + 1)] }))
                          focus(`[data-criterion="${test.id}:${i + 1}"]`)
                        }
                        if (event.key === 'Backspace' && !criterion && test.criteria.length > 1) {
                          event.preventDefault()
                          setTest(test.id, (t) => ({ ...t, criteria: t.criteria.filter((_, j) => j !== i) }))
                          focus(`[data-criterion="${test.id}:${Math.max(0, i - 1)}"]`)
                        }
                      }}
                    />
                  </li>
                ))}
              </ul>
              <Button
                size="sm"
                variant="ghost"
                icon={<Plus />}
                className="eval-test-edit__add"
                onClick={() => {
                  setTest(test.id, (t) => ({ ...t, criteria: [...t.criteria, ''] }))
                  focus(`[data-criterion="${test.id}:${test.criteria.length}"]`)
                }}
              >
                Add a check
              </Button>
            </div>
            {evaluation.tests.length > 1 && (
              <IconButton size="sm" className="eval-test-edit__remove" label={`Remove test ${number + 1}`} icon={<X />} onClick={() => setTests((tests) => tests.filter((t) => t.id !== test.id))} />
            )}
          </li>
        ))}
      </ol>
      <Button
        size="sm"
        variant="ghost"
        icon={<Plus />}
        onClick={() => {
          const id = newId()
          setTests((tests) => [...tests, { id, prompt: '', criteria: [''] }])
          requestAnimationFrame(() => list.current?.querySelector<HTMLElement>(`[data-test="${id}"] textarea`)?.focus())
        }}
      >
        Add test
      </Button>
    </div>
  )
}

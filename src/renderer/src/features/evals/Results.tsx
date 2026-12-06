import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import {
  SETUP_LETTERS,
  describeChanges,
  formatTokens,
  headline,
  progressOf,
  relativeChange,
  sameResult,
  scoreOf,
  totalTokens,
  type Eval,
  type EvalResult,
  type EvalRun,
  type EvalTest,
  type SetupIndex,
} from '@shared/evals'
import { labelOf } from '@shared/models'
import type { ID } from '@shared/types'
import { AlertCircle, Check, ChevronDown, X } from '@/ds/icons'
import { Button, EmptyState, Menu, Morph, Segmented, Spinner } from '@/ds'
import { Markdown } from '@/features/board/Markdown'
import { formatCost, formatDuration, fullDate, timeAgo, useNow } from '@/features/board/time'
import { FixButton } from '@/features/fixes'
import { Section } from './Section'
import { EvalDemo } from './EvalDemo'

const SETUPS = [0, 1] as const

/**
 * A run's results: the verdict in a sentence, the two setups' totals, then each test as a checklist with A's and B's
 * marks side by side and the judge's evidence under each, and the two answers below. Earlier runs are a menu away.
 */
export function Results({ evaluation }: { projectId: ID; evaluation: Eval }) {
  const [picked, setPicked] = useState<ID>()
  const run = evaluation.runs.find((r) => r.id === picked) ?? evaluation.runs.at(-1)
  if (!run) {
    return (
      <Section title="Results">
        <div className="eval-empty">
          <EvalDemo />
          <EmptyState title="No runs yet">
            Run sends each test to Claude Code once per setup, each time in a new folder that holds only that setup’s files. A judge then checks every answer against its list, without knowing which setup wrote it.
          </EmptyState>
        </div>
      </Section>
    )
  }
  return (
    <Section title="Results" aside={<RunPicker runs={evaluation.runs} current={run} onPick={setPicked} />}>
      <RunLine run={run} />
      {run.error && (
        <div className="eval-run-error" role="alert">
          <AlertCircle className="eval-run-error__icon" />
          <span>{run.error}</span>
          {run.fix && <FixButton fix={run.fix} since={run.finishedAt} />}
        </div>
      )}
      <Totals run={run} />
      {run.tests.map((test, index) => (
        <TestResult key={test.id} run={run} test={test} number={index + 1} />
      ))}
    </Section>
  )
}

/** Which run is shown: the newest, or an earlier one picked from the menu. */
function RunPicker({ runs, current, onPick }: { runs: EvalRun[]; current: EvalRun; onPick: (id: ID) => void }) {
  const anchor = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const now = useNow()
  const newest = runs.at(-1)
  return (
    <>
      <button ref={anchor} className="eval-run-picker" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(true)} disabled={runs.length < 2}>
        {current === newest ? 'Latest run' : `Run of ${fullDate(current.startedAt)}`} · {timeAgo(current.startedAt, now)}
        {runs.length > 1 && <ChevronDown className="eval-run-picker__chevron" aria-hidden />}
      </button>
      <Menu
        open={open}
        onClose={() => setOpen(false)}
        anchor={anchor}
        placement="bottom-end"
        searchable={false}
        selected={current.id}
        items={[...runs].reverse().map((run) => ({ value: run.id, label: fullDate(run.startedAt), description: runDescription(run) }))}
        onSelect={onPick}
      />
    </>
  )
}

const runDescription = (run: EvalRun) =>
  [labelOf(run.model), `${run.repeats}× each`, run.state === 'running' ? 'running' : run.state === 'stopped' ? 'stopped' : headlineShort(run)].filter(Boolean).join(' · ')

function headlineShort(run: EvalRun): string | undefined {
  const a = scoreOf(run.results, 0)
  const b = scoreOf(run.results, 1)
  return a.checked && b.checked ? `A ${a.passed}/${a.checked}, B ${b.passed}/${b.checked}` : undefined
}

/** The verdict in a sentence (or how far it has got), and what ran: the model, the judge, how many runs each. */
function RunLine({ run }: { run: EvalRun }) {
  const { finished, total } = progressOf(run)
  const verdict = headline(run)
  const running = run.state === 'running'
  return (
    <div className="eval-run-line">
      <p className="eval-run-line__verdict" aria-live="polite">
        {running && <Spinner size={12} />}
        <Morph>{running ? `${finished} of ${total} answers in${verdict ? `. So far: ${verdict}` : ''}` : (verdict ?? (run.state === 'stopped' ? 'Stopped before any answer was graded.' : 'No answer was graded.'))}</Morph>
      </p>
      <p className="eval-run-line__meta">
        {labelOf(run.model)}
        {run.effort ? `, ${run.effort} effort` : ''} · graded by {labelOf(run.judgeModel)} · {run.repeats === 1 ? 'one run per test and setup' : `${run.repeats} runs per test and setup`} · {describeChanges(run.changes)}
      </p>
    </div>
  )
}

/** The two setups' totals over every test, in the same grid the tests use. */
function Totals({ run }: { run: EvalRun }) {
  const scores = SETUPS.map((setup) => scoreOf(run.results, setup))
  const answers = run.tests.length * run.repeats
  return (
    <div className="eval-grid eval-grid--totals" role="table" aria-label="Totals">
      <GridHead run={run} />
      <GridRow label="Checks passed">
        {scores.map((score, s) => (
          <Cell key={s}>
            <span className="eval-total" data-best={best(scores.map((x) => (x.checked ? x.passed / x.checked : -1)), s, 'high') || undefined}>
              {score.checked ? `${score.passed} of ${score.checked}` : '–'}
            </span>
          </Cell>
        ))}
      </GridRow>
      <GridRow label="Answers that passed every check">
        {scores.map((score, s) => (
          <Cell key={s}>{score.graded ? `${score.perfect} of ${answers}` : '–'}</Cell>
        ))}
      </GridRow>
      <Metrics scores={scores} />
      {scores.some((score) => score.errors) && (
        <GridRow label="Couldn’t run or grade">
          {scores.map((score, s) => (
            <Cell key={s}>{score.errors ? <span className="eval-total--error">{score.errors}</span> : '–'}</Cell>
          ))}
        </GridRow>
      )}
    </div>
  )
}

type Score = ReturnType<typeof scoreOf>

/** Tokens, time and cost, with B's change from A: what the better answers cost. */
function Metrics({ scores }: { scores: Score[] }) {
  const rows: [string, (score: Score) => number, (value: number) => string][] = [
    ['Tokens', (score) => score.tokens, formatTokens],
    ['Time per answer', (score) => score.meanMs, formatDuration],
    ['Cost', (score) => score.costUsd, formatCost],
  ]
  return (
    <>
      {rows.map(([label, value, format]) => (
        <GridRow key={label} label={label}>
          {scores.map((score, s) => {
            const v = value(score)
            const change = s === 1 ? relativeChange(value(scores[0]), v) : undefined
            return (
              <Cell key={s}>
                <span className="eval-metric">{v ? format(v) : '–'}</span>
                {change && <span className="eval-metric__change">{change}</span>}
              </Cell>
            )
          })}
        </GridRow>
      ))}
    </>
  )
}

/** Whether setup `s` has the best value of the two, when they differ. */
function best(values: number[], s: number, want: 'high' | 'low'): boolean {
  if (values.some((v) => v < 0) || values[0] === values[1]) return false
  const winner = want === 'high' ? (values[0] > values[1] ? 0 : 1) : values[0] < values[1] ? 0 : 1
  return winner === s
}

function GridHead({ run, test, attempt }: { run: EvalRun; test?: EvalTest; attempt?: number }) {
  return (
    <div className="eval-grid__row eval-grid__row--head" role="row">
      <span role="columnheader" className="eval-grid__label" />
      {SETUPS.map((setup) => (
        <span key={setup} role="columnheader" className="eval-grid__cell eval-grid__setup">
          <span className="eval-letter" data-setup={SETUP_LETTERS[setup]} aria-hidden>
            {SETUP_LETTERS[setup]}
          </span>
          <span className="eval-grid__setup-name">{run.setups[setup].name}</span>
          {test && <TestStatus run={run} test={test} setup={setup} attempt={attempt ?? 0} />}
        </span>
      ))}
    </div>
  )
}

function GridRow({ label, children, detail }: { label: ReactNode; children: ReactNode; detail?: boolean }) {
  return (
    <div className="eval-grid__row" role="row" data-detail={detail || undefined}>
      <span role="rowheader" className="eval-grid__label">
        {label}
      </span>
      {children}
    </div>
  )
}

const Cell = ({ children }: { children: ReactNode }) => (
  <span role="cell" className="eval-grid__cell">
    {children}
  </span>
)

const resultsOf = (run: EvalRun, testId: ID, setup: SetupIndex) => run.results.filter((r) => r.testId === testId && r.setup === setup)
const resultAt = (run: EvalRun, testId: ID, setup: SetupIndex, attempt: number) => run.results.find((r) => sameResult(r, { testId, setup, attempt }))

/** One test: its checklist with both setups' marks and the judge's evidence, then the two answers. */
function TestResult({ run, test, number }: { run: EvalRun; test: EvalTest; number: number }) {
  const [attempt, setAttempt] = useState(0)
  const shown = SETUPS.map((setup) => resultAt(run, test.id, setup, attempt))

  return (
    <article className="eval-result" aria-label={`Test ${number}`}>
      <header className="eval-result__head">
        <span className="eval-result__number">Test {number}</span>
        <p className="eval-result__prompt">{test.prompt}</p>
        {run.repeats > 1 && (
          <Segmented
            id={`eval-attempt-${run.id}-${test.id}`}
            label="Run shown"
            value={String(attempt)}
            onChange={(value) => setAttempt(Number(value))}
            options={Array.from({ length: run.repeats }, (_, i) => ({ value: String(i), label: `Run ${i + 1}` }))}
          />
        )}
      </header>
      <div className="eval-grid" role="table" aria-label={`Test ${number} checklist`}>
        <GridHead run={run} test={test} attempt={attempt} />
        {test.criteria.map((criterion, i) => (
          <GridRow key={i} label={criterion} detail>
            {SETUPS.map((setup) => (
              <CheckCell key={setup} results={resultsOf(run, test.id, setup)} shown={shown[setup]} index={i} repeats={run.repeats} />
            ))}
          </GridRow>
        ))}
        <GridRow label="Tokens · time">
          {shown.map((result, s) => (
            <Cell key={s}>
              <span className="eval-metric">{result?.tokens ? `${formatTokens(totalTokens(result.tokens))} · ${formatDuration(result.durationMs ?? 0)}` : '–'}</span>
              {s === 1 && shown[0]?.tokens && result?.tokens && <span className="eval-metric__change">{relativeChange(totalTokens(shown[0].tokens), totalTokens(result.tokens))}</span>}
            </Cell>
          ))}
        </GridRow>
      </div>
      <div className="eval-answers">
        {shown.map((result, s) => (
          <Answer key={s} result={result} />
        ))}
      </div>
    </article>
  )
}

/** Where an answer is: waiting, working (with how many setup files it has read), grading, or its score. */
function TestStatus({ run, test, setup, attempt }: { run: EvalRun; test: EvalTest; setup: SetupIndex; attempt: number }) {
  const all = resultsOf(run, test.id, setup)
  const result = resultAt(run, test.id, setup, attempt)
  if (!result) return null
  if (result.state === 'error') return <span className="eval-status eval-status--error">Failed</span>
  if (result.state !== 'done') {
    const read = result.read?.length ?? 0
    const text = result.state === 'queued' ? 'Waiting' : result.state === 'judging' ? 'Grading' : read ? `Working · ${read} read` : 'Working'
    return (
      <span className="eval-status">
        {result.state !== 'queued' && <Spinner size={10} />}
        <Morph>{text}</Morph>
      </span>
    )
  }
  const score = scoreOf(run.results, setup, test.id)
  const perfect = run.repeats === 1 ? score.passed === score.checked : score.perfect === score.graded
  return (
    <span className="eval-status eval-status--score" data-perfect={perfect || undefined}>
      {run.repeats === 1 ? `${score.passed}/${score.checked}` : `${score.passed}/${score.checked} over ${all.filter((r) => r.verdict).length} runs`}
    </span>
  )
}

/** A criterion's mark for one setup: pass or fail (or how many runs passed), with the judge's evidence for the run shown. */
function CheckCell({ results, shown, index, repeats }: { results: EvalResult[]; shown: EvalResult | undefined; index: number; repeats: number }) {
  const graded = results.filter((r) => r.verdict)
  const passes = graded.filter((r) => r.verdict!.checks[index]?.pass).length
  const check = shown?.verdict?.checks[index]
  if (!graded.length) {
    return (
      <span role="cell" className="eval-grid__cell eval-check" data-state="pending">
        –
      </span>
    )
  }
  const tone = passes === graded.length ? 'pass' : passes === 0 ? 'fail' : 'mixed'
  return (
    <span role="cell" className="eval-grid__cell eval-check" data-state={tone}>
      <span className="eval-check__mark" aria-label={repeats === 1 ? (passes ? 'Passed' : 'Failed') : `Passed in ${passes} of ${graded.length} runs`}>
        {tone === 'pass' ? <Check /> : tone === 'fail' ? <X /> : null}
        {repeats > 1 && <span className="eval-check__count">{`${passes}/${graded.length}`}</span>}
      </span>
      {check?.why && <span className="eval-check__why">{check.why}</span>}
    </span>
  )
}

/** One setup's answer for the run shown: what it read and wrote, then the answer itself, folded to a few lines. */
function Answer({ result }: { result: EvalResult | undefined }) {
  const [whole, setWhole] = useState(false)
  const folds = useFolds(result?.answer, whole)
  if (!result) return <div className="eval-answer" />
  return (
    <div className="eval-answer" data-state={result.state}>
      {result.read && result.read.length > 0 && <FileList label="Read" paths={result.read} />}
      {!!result.wrote?.length && <FileList label="Wrote" paths={result.wrote.map((file) => file.path)} />}
      {result.read && result.read.length === 0 && result.state === 'done' && <p className="eval-answer__files">Read none of its setup’s files.</p>}
      {result.error && (
        <div className="eval-answer__error">
          <AlertCircle className="eval-answer__error-icon" />
          <span>{result.error}</span>
          {result.fix && <FixButton fix={result.fix} />}
        </div>
      )}
      {result.answer !== undefined && (
        <>
          <div ref={folds.ref} className="eval-answer__text" data-whole={whole || undefined} data-folded={(folds.overflows && !whole) || undefined}>
            <Markdown text={result.answer || '_No answer._'} />
          </div>
          {(folds.overflows || whole) && (
            <Button size="sm" variant="ghost" className="eval-answer__more" onClick={() => setWhole(!whole)}>
              {whole ? 'Show less' : 'Show the whole answer'}
            </Button>
          )}
        </>
      )}
      {result.verdict?.note && <p className="eval-answer__note">{result.verdict.note}</p>}
    </div>
  )
}

/** Whether a folded answer runs past its fold, measured, so it is offered whole only when some of it is hidden. */
function useFolds(answer: string | undefined, whole: boolean) {
  const ref = useRef<HTMLDivElement>(null)
  const [overflows, setOverflows] = useState(false)
  useLayoutEffect(() => {
    const element = ref.current
    if (!element || whole) return
    const measure = () => setOverflows(element.scrollHeight > element.clientHeight + 1)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [answer, whole])
  return { ref, overflows }
}

function FileList({ label, paths }: { label: string; paths: string[] }) {
  return (
    <p className="eval-answer__files">
      <span className="eval-answer__files-label">{label}</span>
      {paths.map((path) => (
        <span key={path} className="eval-file" title={path}>
          {path.slice(path.lastIndexOf('/') + 1)}
        </span>
      ))}
    </p>
  )
}

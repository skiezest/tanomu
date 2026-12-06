import { Check, GitCompareArrows, Play, X } from '@/ds/icons'
import { useResolvedTheme } from '@/ds'
import { Collapse, Roll, Spinner, Stage, Window, type Act } from '@/features/welcome/kit'
import './EvalDemo.css'

// What an eval is for, in one loop: the same test goes to two setups of your notes and skills, a judge checks both
// answers against the same list, and you see which setup did the job.
//
// Beats: you press Run; both agents start, each in a folder holding only its setup's files, and you see what each
// reads (B finds the release checklist A doesn't have); both answers go to the judge; the marks land row by row, A's
// and B's side by side; the verdict sums it up. It holds, then clears and starts over.
//
// Real strings, from the sample project's iOS playbook (the release-checklist note). The answers themselves aren't
// shown: the checklist is the story.

type Phase = 'idle' | 'working' | 'grading' | 'done'

type S = {
  phase: Phase
  /** Files each setup has read so far. */
  read: [number, number]
  /** How many rows of marks have landed. */
  marks: number
  verdict: boolean
  leaving: boolean
}

const initial: S = { phase: 'idle', read: [0, 0], marks: 0, verdict: false, leaving: false }
const poster: S = { phase: 'done', read: [2, 3], marks: 3, verdict: true, leaving: false }

const CHECKS: { text: string; marks: [boolean, boolean] }[] = [
  { text: 'Opens with a one-line summary', marks: [true, true] },
  { text: 'Gives each change its own bullet', marks: [false, true] },
  { text: 'Names the TestFlight build', marks: [false, true] },
]
const SETUPS = [
  { letter: 'A', name: 'Without' },
  { letter: 'B', name: 'With checklist' },
] as const

const REST = { at: 'rest', x: 0.5, y: 0.5 }

async function script(a: Act<S>) {
  await a.wait(500)

  // 1. Run: both setups get the test
  a.mark('run')
  await a.click('run')
  await a.set({ phase: 'working' })
  await a.move(REST)

  // 2. Each agent reads its own setup's notes; B finds the checklist
  a.mark('read')
  await a.wait(600)
  await a.set({ read: [1, 1] })
  await a.wait(500)
  await a.set({ read: [2, 2] })
  await a.wait(450)
  await a.set({ read: [2, 3] })
  await a.wait(700)

  // 3. The judge checks both answers against the same list, not knowing which setup wrote which
  a.mark('grade')
  await a.set({ phase: 'grading' })
  await a.wait(1100)

  // 4. The marks land, then the verdict
  a.mark('marks')
  await a.set({ phase: 'done', marks: 1 })
  await a.wait(220)
  await a.set({ marks: 2 })
  await a.wait(220)
  await a.set({ marks: 3 })
  await a.wait(450)
  await a.set({ verdict: true })
  await a.wait(2800)

  // It clears together, then resets unseen
  a.mark('exit')
  await a.set({ leaving: true })
  await a.wait(450)
  await a.snap({ ...initial })
}

/** A short loop of an eval running: two setups, one test, the judge's marks side by side. Inert: it only shows. */
export function EvalDemo() {
  const theme = useResolvedTheme()
  return (
    <div className="eval-demo" inert>
      <Stage<S> width={720} height={318} theme={theme} initial={initial} poster={poster} script={script} cursor={{ at: REST }}>
        {(s) => <Scene s={s} />}
      </Stage>
    </div>
  )
}

function status(s: S, setup: 0 | 1): string {
  if (s.phase === 'idle') return 'Waiting'
  if (s.phase === 'working') return s.read[setup] ? `${s.read[setup]} read` : 'Working'
  if (s.phase === 'grading') return 'Grading'
  const passed = CHECKS.filter((check) => check.marks[setup]).length
  return `${passed}/${CHECKS.length}`
}

function Scene({ s }: { s: S }) {
  const lead = (
    <span className="eval-demo__crumbs">
      <GitCompareArrows size={13} className="eval-demo__muted" />
      <span>Release notes</span>
    </span>
  )
  const toolbar = (
    <span className="eval-demo__run" data-target="run" data-on={s.phase !== 'idle' || undefined}>
      <Play size={11} />
      Run
    </span>
  )
  return (
    <Window lead={lead} toolbar={toolbar} className="eval-demo__win" body={{ className: 'eval-demo__body' }}>
      <div className="eval-demo__page" data-leaving={s.leaving || undefined}>
        <p className="eval-demo__prompt">
          <span className="eval-demo__muted">Test 1</span> Write the release notes for Focus 2.4
        </p>
        <div className="eval-demo__grid">
          <span className="eval-demo__row eval-demo__row--head">
            <span />
            {SETUPS.map((setup, i) => (
              <span key={setup.letter} className="eval-demo__cell eval-demo__setup">
                <span className="eval-demo__letter" data-setup={setup.letter}>
                  {setup.letter}
                </span>
                <span className="eval-demo__name">{setup.name}</span>
                <span className="eval-demo__status" data-done={s.phase === 'done' || undefined} data-perfect={(s.phase === 'done' && CHECKS.every((c) => c.marks[i])) || undefined}>
                  {(s.phase === 'working' || s.phase === 'grading') && <Spinner size={10} />}
                  <Roll>{status(s, i as 0 | 1)}</Roll>
                </span>
              </span>
            ))}
          </span>
          {CHECKS.map((check, row) => (
            <span key={check.text} className="eval-demo__row">
              <span className="eval-demo__label">{check.text}</span>
              {check.marks.map((pass, i) => (
                <span key={i} className="eval-demo__cell eval-demo__mark" data-shown={s.marks > row || undefined} data-pass={pass || undefined}>
                  {s.marks > row ? pass ? <Check size={14} /> : <X size={14} /> : '–'}
                </span>
              ))}
            </span>
          ))}
        </div>
        <Collapse open={s.verdict} reveal="drop">
          <p className="eval-demo__verdict">B passes 3 of 3 checks, A 1 of 3. B read the release checklist; A had no such note.</p>
        </Collapse>
      </div>
      <span className="eval-demo__rest" data-target="rest" />
    </Window>
  )
}

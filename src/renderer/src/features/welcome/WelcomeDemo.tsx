import { ChevronRight, Plus } from '@/ds/icons'
import { SCOP_MARK_VIEWBOX, ScopMarkGlyph } from '@/ds/ScopMark'
import { Bar, Collapse, Roll, Slot, Spinner, Stage, Window, type Act, type Rect } from './kit'
import './welcome-demo.css'

// Tanomu's onboarding loop: a task written on the board is picked up by an agent
// that does the rest on its own.
//
// Beats: you add a task to the Inbox and type its title; the agent's avatar lands
// on the card and the card glides to Working, a live line under it; the
// task's thread rises in with a UI subagent working; a simulator screenshot
// lands in the thread as the subagent finishes; the card glides on to In
// Review. The payoff holds, then the thread and the card leave together and
// the next task is written.
//
// Built from the dark-hero gold (inset top-left, off the right and bottom,
// depth from surface steps on near-black) with the linear study's issue marks
// and the controls specimen's Slot for the column-to-column move.
//
// Real strings: the board's crumbs and column names (the story is the card
// crossing them), the focal ticket, its live line and its thread. Every other
// card is placeholder.

type Column = 'todo' | 'progress' | 'review'

type S = {
  created: boolean
  title: string
  editing: boolean
  agent: boolean
  col: Column
  lifted: boolean
  step: number
  thread: boolean
  shot: boolean
  leaving: boolean
}

const TITLE = 'Onboarding screen for the iOS app'
const ACTIVITY = ['Reading the codebase', 'Spawned UI subagent', 'Captured the simulator', 'Ready for review']

const initial: S = { created: false, title: '', editing: false, agent: false, col: 'todo', lifted: false, step: -1, thread: false, shot: false, leaving: false }
const poster: S = { created: true, title: TITLE, editing: false, agent: true, col: 'review', lifted: false, step: 3, thread: true, shot: true, leaving: false }

// The card's height at rest, and with its live line open
const CARD = 104
const CARD_LIVE = 138
const GAP = 8

// Placeholder cards: a title line or two, the meta chips, sometimes a label
type Filler = { w: number; kind: number; two?: number }

const FILLER: Record<Column | 'done', Filler[]> = {
  todo: [{ w: 120, kind: 1 }, { w: 132, kind: 2 }, { w: 108, kind: 0 }],
  progress: [{ w: 140, kind: 0 }, { w: 112, kind: 1 }, { w: 156, kind: 2, two: 70 }],
  review: [{ w: 104, kind: 2 }, { w: 148, kind: 1, two: 84 }, { w: 126, kind: 0 }],
  done: [{ w: 96, kind: 1 }, { w: 120, kind: 0 }, { w: 140, kind: 2 }],
}

const REST = { at: 'rest', x: 0.5, y: 0.5 }

async function script(a: Act<S>) {
  await a.wait(300)

  // 1. You add a task to the Inbox and write its title
  a.mark('create')
  await a.move({ at: 'add', x: 0.5, y: 0.5 })
  await a.click()
  await a.set({ created: true, editing: true })
  await a.wait(450)
  await a.type('title', TITLE, { interval: 38 })
  await a.wait(250)
  await a.set({ editing: false })
  await a.move(REST)

  // 2. The agent picks it up and moves it to Working
  a.mark('pickup')
  await a.wait(300)
  await a.set({ agent: true })
  await a.wait(500)
  // The card settles flat over the last part of its glide, never after it
  await a.set({ col: 'progress', lifted: true })
  await a.wait(420)
  await a.set({ lifted: false })
  await a.wait(330)
  await a.set({ step: 0 })
  await a.wait(1100)

  // 3. A subagent spawns: the task's thread rises in with it
  a.mark('subagent')
  await a.set({ step: 1, thread: true })
  await a.wait(1600)

  // 4. A simulator screenshot lands in the thread
  a.mark('screenshot')
  await a.set({ shot: true, step: 2 })
  await a.wait(1300)

  // 5. Done: the card moves on to Review
  a.mark('review')
  await a.set({ col: 'review', lifted: true })
  await a.wait(420)
  await a.set({ lifted: false })
  await a.wait(330)
  await a.set({ step: 3 })
  await a.wait(2200)

  // The loop's additions leave together, last first, then reset unseen
  a.mark('exit')
  await a.set({ thread: false })
  await a.wait(80)
  await a.set({ leaving: true })
  await a.wait(600)
  await a.snap({ ...initial })
}

export function WelcomeDemo() {
  return (
    <Stage<S>
      width={720}
      height={400}
      theme="dark"
      initial={initial}
      poster={poster}
      script={script}
      cursor={{ at: REST }}
      className="scw"
    >
      {(s, rect) => <Scene s={s} rect={rect} />}
    </Stage>
  )
}

function Scene({ s, rect }: { s: S; rect: (name: string) => Rect }) {
  const at = s.created && !s.leaving ? s.col : null
  const live = s.step >= 0
  const height = live ? CARD_LIVE : CARD
  const list = rect(`list-${s.col}`)
  const count = (col: Column) => FILLER[col].length + (at === col ? 1 : 0)

  const lead = (
    <div className="scw-crumbs">
      <span className="scw-crumbs__muted">Tanomu</span>
      <ChevronRight size={12} className="scw-crumbs__sep" />
      <span>Board</span>
    </div>
  )

  return (
    <>
      <Window lead={lead} className="scw-win" body={{ className: 'scw-body' }}>
        <div className="scw-board">
          <Lane id="todo" name="Inbox" count={count('todo')} open={at === 'todo'} height={height} filler={FILLER.todo} add />
          <Lane id="progress" name="Working" count={count('progress')} open={at === 'progress'} height={height} filler={FILLER.progress} />
          <Lane id="review" name="Review" count={count('review')} open={at === 'review'} height={height} filler={FILLER.review} />
          <Lane id="done" filler={FILLER.done} />
        </div>
        <span className="scw-rest" data-target="rest" />
      </Window>

      {list.width > 0 && (
        <div
          className="scw-card-at"
          data-shown={(s.created && !s.leaving) || undefined}
          data-lifted={s.lifted || undefined}
          style={{ width: list.width, transform: `translate(${list.x}px, ${list.y}px)` }}
        >
          <Card s={s} />
        </div>
      )}

      <Thread s={s} />
    </>
  )
}


function Lane({ id, name, count, open, height, filler, add }: { id: Column | 'done'; name?: string; count?: number; open?: boolean; height?: number; filler: Filler[]; add?: boolean }) {
  return (
    <section className="scw-lane">
      <header className="scw-lane__head">
        {name ? (
          <>
            <StatusGlyph col={id as Column} />
            <span className="scw-lane__name">{name}</span>
            <span className="scw-lane__count">
              <Roll>{String(count)}</Roll>
            </span>
            {add && (
              <span className="scw-lane__add" data-target="add" data-cursor="pointer">
                <Plus size={14} />
              </span>
            )}
          </>
        ) : (
          <>
            <StatusGlyph col="done" />
            <Bar w={36} h={6} tone={3} />
          </>
        )}
      </header>
      <div className="scw-lane__list" data-target={`list-${id}`}>
        {open !== undefined && <Slot open={open} height={height ?? CARD} gap={GAP} />}
        {filler.map((f, i) => (
          <FillerCard key={i} {...f} />
        ))}
      </div>
    </section>
  )
}

function FillerCard({ w, kind, two }: Filler) {
  return (
    <div className="scw-card scw-card--filler">
      <div className="scw-card__head">
        <Bar w={34} h={5} tone={2} />
      </div>
      <div className="scw-card__line">
        <Bar w={w} h={6} tone={3} />
      </div>
      {two && (
        <div className="scw-card__line">
          <Bar w={two} h={6} tone={3} />
        </div>
      )}
      <div className="scw-card__meta">
        <span className="scw-chip" />
        <span className="scw-chip" />
        {kind > 0 && (
          <span className="scw-tag">
            <i className="scw-tag__dot" data-filler />
            <Bar w={kind === 1 ? 22 : 16} h={5} tone={2} />
          </span>
        )}
      </div>
    </div>
  )
}

function Card({ s }: { s: S }) {
  const step = Math.max(s.step, 0)
  return (
    <article className="scw-card scw-card--focal" data-target="card">
      <header className="scw-card__head">
        <span className="scw-card__key">SCP-7</span>
        <span className="scw-card__agent" data-on={s.agent || undefined}>
          <AgentMark size={16} />
        </span>
      </header>
      <div className="scw-card__title" data-target="title" data-cursor="ibeam" data-typing={s.editing || undefined}>
        {s.title}
        {s.editing && <span className="scw-caret" data-typing />}
      </div>
      <footer className="scw-card__meta">
        <span className="scw-chip">
          <PriorityGlyph />
        </span>
        <span className="scw-tag">
          <i className="scw-tag__dot" />
          iOS
        </span>
      </footer>
      <Collapse open={s.step >= 0}>
        <div className="scw-live" data-done={s.step >= 3 || undefined}>
          <span className="scw-live__row">
            <span className="scw-live__mark">
              <span className="scw-live__dot" />
            </span>
            <Roll>{ACTIVITY[step]!}</Roll>
          </span>
        </div>
      </Collapse>
    </article>
  )
}

function Thread({ s }: { s: S }) {
  return (
    <aside className="scw-thread" data-shown={s.thread || undefined}>
      <header className="scw-thread__head">
        <span className="scw-thread__title">Activity</span>
        <span className="scw-card__key">SCP-7</span>
      </header>
      <div className="scw-entry">
        <AgentMark size={16} />
        <span className="scw-entry__name">UI subagent</span>
        <span className="scw-entry__state" data-done={s.shot || undefined}>
          <Spinner size={12} className="scw-entry__spin" />
          <CheckGlyph />
        </span>
      </div>
      {/* The thread grows by the screenshot's height as it lands */}
      <Collapse open={s.shot} reveal="drop">
        <div className="scw-shot">
          <Screenshot />
          <div className="scw-shot__text">
            <span className="scw-shot__name">Simulator</span>
            <span className="scw-shot__meta">iPhone 17 Pro</span>
          </div>
        </div>
      </Collapse>
    </aside>
  )
}

// The screenshot's content: the onboarding screen the agent built
function Screenshot() {
  return (
    <div className="scw-phone">
      <span className="scw-phone__art" />
      <span className="scw-phone__line" style={{ width: 26 }} />
      <span className="scw-phone__line scw-phone__line--faint" style={{ width: 20 }} />
      <span className="scw-phone__button" />
    </div>
  )
}

// Tanomu's status circles: the ring fills as work moves along
function StatusGlyph({ col }: { col: Column | 'done' }) {
  const pie = col === 'progress' ? 0.5 : col === 'review' ? 0.75 : 0
  const angle = pie * 2 * Math.PI
  const r = 3.5
  return (
    <svg className="scw-status" data-col={col} width="14" height="14" viewBox="0 0 14 14" aria-hidden>
      {col === 'done' ? (
        <>
          <circle cx="7" cy="7" r="7" className="scw-status__fill" />
          <path d="M4.2 7.2 6.1 9l3.7-4" className="scw-status__tick" fill="none" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </>
      ) : (
        <>
          <circle cx="7" cy="7" r="6" fill="none" strokeWidth="1.5" className="scw-status__ring" />
          {pie > 0 && <path d={`M7 7V${7 - r}A${r} ${r} 0 ${pie > 0.5 ? 1 : 0} 1 ${7 + r * Math.sin(angle)} ${7 - r * Math.cos(angle)}Z`} className="scw-status__fill" />}
        </>
      )}
    </svg>
  )
}

// An agent's avatar, as in the thread: Tanomu's mark on a light disc
function AgentMark({ size }: { size: number }) {
  return (
    <svg className="scw-agent" width={size} height={size} viewBox="0 0 16 16" aria-hidden>
      <circle cx="8" cy="8" r="8" className="scw-agent__disc" />
      <svg className="scw-agent__logo" x="3.2" y="3.2" width="9.6" height="9.6" viewBox={SCOP_MARK_VIEWBOX}>
        <ScopMarkGlyph />
      </svg>
    </svg>
  )
}

function PriorityGlyph() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden className="scw-pri">
      {[0, 1, 2].map((i) => (
        <rect key={i} x={1 + i * 3.6} y={7 - i * 2.5} width="2.4" height={4 + i * 2.5} rx="0.8" data-on={i < 2 || undefined} />
      ))}
    </svg>
  )
}

function CheckGlyph() {
  return (
    <svg className="scw-entry__check" width="12" height="12" viewBox="0 0 12 12" aria-hidden>
      <circle cx="6" cy="6" r="6" />
      <path d="M3.4 6.2 5.1 7.8 8.6 4.4" fill="none" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

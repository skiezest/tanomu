import { useMemo, type ReactNode } from 'react'
import { ArrowDownUp, ArrowLeft, ArrowRight, ArrowUp, ArrowUpRight, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronsDownUp, FilePlus2, Focus, FolderPlus, GitFork, History, Link2, Mic, Minus, PanelLeft, PanelRight, Paperclip, Plus, Search, SlidersHorizontal, SquarePen, Undo2, Waypoints, X } from '../../src/renderer/src/ds/icons'
import { GraphCanvas, type GraphCanvasHandle } from '../../src/renderer/src/features/maps/graph/GraphCanvas'
import { withProposed } from '../../src/renderer/src/features/maps/graph/proposed'
import type { GraphDisplay, GraphForces } from '../../src/renderer/src/features/maps/graph/engine'
import { Stage, type Act, type Point, type Rect } from '../../src/renderer/src/features/welcome/kit'
import { BRANCH, ENTRY, NOTES, checkReply, graphOf, linksOf, listed, mentionsOf, withBranch } from './notes'
import './demo.css'

// The landing page's demo: Tanomu's maps with the Delegate in its floating window, playing on their own.
// Nobody can click it; it shows what Obsidian can't do: you ask, and an agent works on several notes
// of your skills library at once while the graph shows it happen.
//
// Beats: you open the Delegate from its pill at the bottom right (⌘J), and the graph moves over to make
// room beside it. You ask what's missing. The Delegate checks the map, finds nothing broken, only topics
// missing, and offers a branch. You say yes and it proposes three notes as a checklist. Add branch:
// it writes them one by one, each linking back to the notes it builds on, then links them from the
// index, so they grow onto the graph and show up in the open note. Hovering one lights its links.
// The graph shows the Delegate at work as the app's does (GraphIsland): what it reads lights up, the
// notes it proposes hang off the index as dashed outlines, and each one it writes turns solid and stays
// lit for a moment. Undone, they shrink away.
// Then the columns take turns, as the app's do (knowledge/design/sliding-columns.md): docked beside the note and
// the graph (⌘⇧J) with the maps sidebar open too (⌘\), there's no room for all four, so the sidebar comes in and the
// Delegate waits at the window's right edge, 60px of it showing under a veil. The pointer rests on it and the whole
// row leans toward it, a glass button on it; a click slides the columns over, and the sidebar waits at the left.
// Undo on each change takes them away again; a new conversation, closing the Delegate and the sidebar are the start.
//
// The graph is the app's own (GraphCanvas and its engine); the Delegate is the app's markup and styles
// (DelegateWindow, DelegateIsland, DelegateMessageView, Snippet, ChangeRows, DelegateComposer) at its real sizes, with
// what the browser build's Delegate says and does for an iOS map (bridge/demoLibrarian.ts).

const STEPS = ['empty', 'asked', 'checked', 'yes', 'proposed', 'adding', 'added'] as const
type Step = (typeof STEPS)[number]

type S = {
  /** The Delegate's window is open; closed, it's the pill at the bottom right. */
  open: boolean
  step: Step
  /** The message box, as far as it is typed. */
  draft: string
  /** The caret is in the message box. */
  typing: boolean
  /** The Delegate's live step while it works. */
  activity: string
  /** How many of the branch's notes it has written, and whether the index links them yet. */
  written: number
  linked: boolean
  /** Changes undone, counted from the last. */
  undone: number
  /** What the cursor is over, for hover states. */
  hover: string | null
  /** A button being pressed. */
  pressed: string | null
  /** The Delegate docked beside the note and the graph (⌘⇧J) instead of floating. */
  docked: boolean
  /** The maps sidebar is open (⌘\). */
  sidebar: boolean
  /** With the sidebar and the docked Delegate open there's no room for both: one waits at its edge of the window. */
  parked: 'sidebar' | 'delegate' | null
  /** The pointer rests on the waiting one's peek, and the row leans toward it. */
  lean: boolean
}

const MAP = 'iOS playbook'
const PROJECT = 'Focus app'
const ASK = 'What’s missing from our skills?'
const YES = 'Yes, propose a branch'
const EXAMPLES = [ASK, 'Find notes that say the same thing', 'Write a skill for how we release']
const CHANGES = [...BRANCH.map((note) => `Added ${MAP}/${note.name}.md`), `Edited ${MAP}/${ENTRY}.md`]

const initial: S = { open: false, step: 'empty', draft: '', typing: false, activity: '', written: 0, linked: false, undone: 0, hover: null, pressed: null, docked: false, sidebar: false, parked: null, lean: false }
const poster: S = { ...initial, open: true, step: 'added', written: BRANCH.length, linked: true }

const W = 1000
const H = 720
// Under 600px of column (phones): the graph above the Delegate, no note.
const COMPACT = { below: 600, width: 600, height: 780 }
const REST = { at: 'rest', x: 0.5, y: 0.5 }

// The app's defaults (graph/settings.ts)
const FORCES: GraphForces = { center: 0.5, repel: 10, link: 1, distance: 80 }
const DISPLAY: GraphDisplay = { nodeSize: 1, linkThickness: 1, textFade: 0.7 }
const ROOTS = [ENTRY]
const noop = () => {}

const graph: { current: GraphCanvasHandle | null } = { current: null }

// What the Delegate reads: checking the map, every note from the index on; proposing the branch, the
// index and the notes the new ones will link back to.
const EVERY_NOTE = [ENTRY, ...Object.keys(NOTES).filter((name) => name !== ENTRY)]
const BUILDS_ON = [ENTRY, ...new Set(BRANCH.flatMap((note) => linksOf(note.body)).filter((name) => name in NOTES && name !== ENTRY))]

/** The branch's notes the graph shows as proposed: all three once the checklist is up, then those not written yet. */
function ghostsOf(s: S) {
  if (s.step !== 'proposed' && s.step !== 'adding') return undefined
  return { from: ENTRY, notes: BRANCH.slice(s.written).map((note) => ({ path: note.name, title: note.title })) }
}
const reached = (s: S, step: Step) => STEPS.indexOf(s.step) >= STEPS.indexOf(step)

/** The map as it stands: what the Delegate has written and linked, less what was undone since (the index edit first, then the notes, last first). */
function mapOf(s: S) {
  const written = s.undone > 1 ? Math.max(0, BRANCH.length - (s.undone - 1)) : s.written
  return withBranch(written, s.linked && s.undone === 0)
}

/** A node's centre, in stage pixels. */
function nodeAt(a: Act<S>, id: string): Point {
  const c = a.rect('graph-canvas')
  const p = graph.current?.pointOf(id)
  return p ? { x: c.x + p.x, y: c.y + p.y } : { x: c.x + c.width / 2, y: c.y + c.height / 2 }
}

function pointer(a: Act<S>, type: 'move' | 'leave', at: Point) {
  const c = a.rect('graph-canvas')
  graph.current?.pointer(type, at.x - c.x, at.y - c.y)
}

async function press(a: Act<S>, name: string) {
  await a.set({ pressed: name })
  await a.click()
  await a.set({ pressed: null })
}

/** The demo's beats. `pace` scales the holds between them: 1 on the page; the cut for X, with nothing to read, holds less. */
async function script(a: Act<S>, pace: number) {
  const hold = (ms: number) => a.wait(Math.round(ms * pace))
  await a.wait(600)

  // 1. Open the Delegate: its window springs up from the pill, and the graph moves over beside it
  a.mark('open')
  await a.move({ at: 'launcher', x: 0.4, y: 0.5 })
  await press(a, 'launcher')
  await a.set({ open: true })
  await fitGraph(a)
  await hold(1000)

  // 2. Ask what's missing: the example fills the message box
  a.mark('ask')
  await a.move({ at: 'example-0', x: 0.32, y: 0.5 })
  await a.set({ hover: 'example-0' })
  await a.click()
  await a.set({ draft: ASK, typing: true, hover: null })
  await a.wait(420)
  await a.key('enter')
  await a.set({ draft: '', step: 'asked', activity: `Checking ${MAP}` })
  a.mark('read')
  graph.current?.signal('read', EVERY_NOTE)
  await a.move(REST)
  await hold(1700)

  // 3. It checks the map: nothing broken, three topics missing
  a.mark('check')
  await a.set({ step: 'checked' })
  await hold(2500)

  // 4. Yes: it proposes a branch of three notes
  a.mark('propose')
  await a.move({ at: 'composer', x: 0.3, y: 0.3 })
  await a.click()
  await a.type('draft', YES, { interval: 34 })
  await a.wait(220)
  await a.key('enter')
  await a.set({ draft: '', typing: false, step: 'yes', activity: `Reading ${MAP}` })
  graph.current?.signal('read', BUILDS_ON)
  await a.wait(1100)
  await a.set({ step: 'proposed' })
  await hold(2600) // time to read the three notes before they're added

  // 5. Add branch: it writes the notes one by one, then links them from the index
  a.mark('add')
  await a.move({ at: 'add-branch', x: 0.4, y: 0.5 })
  await press(a, 'add-branch')
  await a.set({ step: 'adding', activity: `Writing “${BRANCH[0].title}”` })
  await a.move(REST)
  for (let i = 0; i < BRANCH.length; i++) {
    await a.wait(560)
    await a.set({ written: i + 1, activity: i + 1 < BRANCH.length ? `Writing “${BRANCH[i + 1].title}”` : 'Linking them from the index' })
    graph.current?.signal('new', [BRANCH[i].name])
  }
  await a.wait(600)
  await a.set({ linked: true })
  graph.current?.signal('new', [ENTRY])
  await a.wait(250)
  await a.set({ step: 'added' })
  await hold(1300)

  // 6. A new note on the graph: hovering it lights the notes it links to
  a.mark('hover')
  const feel = (at: Point) => pointer(a, 'move', at)
  const node = nodeAt(a, BRANCH[0].name)
  await a.move(node, { onMove: feel })
  feel(node)
  await hold(1500)

  // 7. The columns take turns (wide only; a phone has no room for columns). Dock the Delegate, then open the
  // sidebar: the sidebar comes in and the Delegate waits at the right edge. Rest on its peek, the row leans
  // toward it; click, and the columns slide over, the sidebar waiting at the left edge instead.
  let left = false
  if (a.layout === 'wide') {
    a.mark('dock')
    await a.move({ at: 'graph-canvas', x: 0.2, y: 0.88 }, { onMove: feel })
    pointer(a, 'leave', node)
    left = true
    await a.key('shift+cmd+j')
    await a.set({ docked: true })
    await settle(a)
    await hold(500)

    a.mark('sidebar')
    await a.key('cmd+\\')
    await a.set({ sidebar: true, parked: 'delegate' })
    await settle(a)
    await hold(400)

    a.mark('peek')
    await a.move({ at: 'peek', x: 0.62, y: 0.6 })
    await a.cursor('hand')
    await a.wait(80)
    await a.set({ lean: true })
    await hold(1300)

    a.mark('switch')
    await press(a, 'peek-button')
    await a.set({ lean: false, parked: 'sidebar' })
    await a.cursor('pointer')
    await settle(a)
    await hold(500)
  }

  // 8. Undo each change, last first: the index edit, then the notes
  a.mark('undo')
  for (let i = CHANGES.length - 1; i >= 0; i--) {
    const row = `change-${i}`
    const first = i === CHANGES.length - 1
    await a.move({ at: row, x: 0.86, y: 0.5 }, first && !left ? { onMove: feel } : first ? {} : { duration: 260 })
    if (first && !left) pointer(a, 'leave', node)
    await a.set({ hover: row })
    await press(a, `undo-${i}`)
    await a.set({ undone: CHANGES.length - i })
    await a.wait(300)
  }
  await a.set({ hover: null })
  await hold(700)

  // 9. A new conversation, then close the Delegate (and the sidebar, if it's open): where it started
  a.mark('new')
  await a.move('new-chat')
  await press(a, 'new-chat')
  await a.set((s) => ({ ...initial, open: true, docked: s.docked, sidebar: s.sidebar, parked: s.parked }))
  await hold(500)
  a.mark('close')
  await a.move('close', { duration: 320 })
  await press(a, 'close')
  await a.set({ open: false, parked: null })
  if (a.layout === 'wide') {
    await settle(a)
    await a.move(REST)
    await hold(300)
    a.mark('sidebar-off')
    await a.key('cmd+\\')
    await a.set({ sidebar: false })
    await settle(a)
    await a.snap({ docked: false })
  } else await fitGraph(a)
  await a.move(REST)
  await hold(1200)
}

/** The columns slide (--td-slide, 800ms): once they've landed, ease the graph to fit its island. */
async function settle(a: Act<S>) {
  await a.wait(800)
  graph.current?.fit()
}

/** The graph's canvas has just changed size (the Delegate opened or closed): once it has its new size, ease the graph to fit it. */
async function fitGraph(a: Act<S>) {
  await a.wait(40)
  graph.current?.fit()
}

// One function each, so the stage never sees a new script and starts over.
const pageScript = (a: Act<S>) => script(a, 1)
const quickScript = (a: Act<S>) => script(a, 0.5)

export function Demo({ still, quick }: { still?: boolean; quick?: boolean }) {
  return (
    <Stage<S>
      width={W}
      height={H}
      compact={COMPACT}
      fill
      theme="dark"
      initial={initial}
      poster={poster}
      script={still ? undefined : quick ? quickScript : pageScript}
      cursor={still ? undefined : { at: REST }}
      keys="bottom-right"
      className="td"
      unframed
    >
      {(s, rect) => <Scene s={s} rect={rect} />}
    </Stage>
  )
}

function Scene({ s, rect }: { s: S; rect: (name: string) => Rect }) {
  const notes = useMemo(() => mapOf(s), [s.written, s.linked, s.undone])
  const ghosts = useMemo(() => ghostsOf(s), [s.step, s.written])
  const data = useMemo(() => withProposed(graphOf(notes), ghosts, (id) => id, ENTRY), [notes, ghosts])
  return (
    <div className="td-window">
      <TopBar sidebar={s.sidebar} />
      {/* The columns, in a frame that fades them out at the window's sides while one waits there; the row inside
          leans toward the waiting one (App.css and StripEdge.css in the app). */}
      <div className="td-frame" data-open={s.open || undefined} data-docked={s.docked || undefined} data-sidebar={s.sidebar || undefined} data-parked={s.parked ?? undefined} data-lean={s.lean || undefined}>
        <div className="td-row">
          <Sidebar notes={notes} />
          <div className="td-main">
            <Editor notes={notes} />
            <aside className="td-island td-graph">
            <header className="td-graph__head">
          <Segmented rect={rect} />
          <span className="td-meta">This map · {Object.keys(notes).length} notes</span>
            </header>
        <div className="td-graph__stage" data-target="graph-canvas" data-beside={(s.open && !s.docked) || undefined}>
          <GraphCanvas ref={(h) => void (graph.current = h)} data={data} layout="graph" roots={ROOTS} activeId={ENTRY} forces={FORCES} display={DISPLAY} onOpen={noop} />
          <span className="td-tool td-graph__settings">
            <SlidersHorizontal size={14} />
          </span>
          <span className="td-zoom">
            <span className="td-tool"><Minus size={14} /></span>
            <span className="td-tool"><Focus size={14} /></span>
            <span className="td-tool"><Plus size={14} /></span>
          </span>
        </div>
            </aside>
          </div>
          <Delegate s={s} />
        </div>
        <Peek s={s} />
      </div>
      <Launcher s={s} />
      <span className="td-rest" data-target="rest" />
    </div>
  )
}

/** The window's top bar (TopBar.css): the traffic lights, history, the project switcher, the panel buttons: the maps sidebar's (on while it's open) and the graph's. */
function TopBar({ sidebar }: { sidebar: boolean }) {
  return (
    <header className="td-bar">
      <span className="td-lights">
        <i />
        <i />
        <i />
      </span>
      <span className="td-history">
        <span className="td-tool"><ArrowLeft size={14} /></span>
        <span className="td-tool" data-off><ArrowRight size={14} /></span>
      </span>
      <span className="td-switcher">
        <span className="td-pmark">F</span>
        {PROJECT}
        <ChevronDown size={12} />
      </span>
      <span className="td-tool td-bar__sidebar" data-on={sidebar || undefined}><PanelLeft size={14} /></span>
      <span className="td-spacer" />
      <span className="td-bar__trail">
        <span className="td-tool"><Search size={14} /></span>
        <span className="td-tool" data-on><PanelRight size={14} /></span>
      </span>
    </header>
  )
}

/** The maps sidebar (MapsSidebar.css, FileTree.css), on the window's glass: the way back to every map, then the map's notes. */
function Sidebar({ notes }: { notes: Record<string, string> }) {
  return (
    <nav className="td-sidebar">
      <span className="td-back">
        <ChevronLeft size={14} className="td-back__chevron" />
        <Waypoints size={14} className="td-back__icon" />
        {MAP}
      </span>
      <div className="td-files__bar">
        <span className="td-files__heading">Notes</span>
        <span className="td-tool"><FilePlus2 size={14} /></span>
        <span className="td-tool"><FolderPlus size={14} /></span>
        <span className="td-tool"><ArrowDownUp size={14} /></span>
        <span className="td-tool"><ChevronsDownUp size={14} /></span>
      </div>
      <div className="td-files">
        {Object.keys(notes)
          .sort()
          .map((name) => (
            <span className="td-file" aria-current={name === ENTRY || undefined} key={name}>
              {name}
            </span>
          ))}
      </div>
    </nav>
  )
}

/** Over the waiting column's peek (StripEdge): the target, and the glass button with a chevron toward its side that fades in while the row leans. */
function Peek({ s }: { s: S }) {
  const side = s.parked === 'sidebar' ? 'left' : 'right'
  return (
    <span className="td-peek" data-target="peek" data-side={side} data-shown={s.parked ? true : undefined}>
      <span className="td-peek__button" data-target="peek-button" data-pressed={s.pressed === 'peek-button' || undefined}>
        {side === 'left' ? <ChevronLeft size={16} /> : <ChevronRight size={16} />}
      </span>
    </span>
  )
}

/** Tree or Graph (Controls.css), on Graph. */
function Segmented({ rect }: { rect: (name: string) => Rect }) {
  const seg = rect('seg')
  const on = rect('mode-graph')
  return (
    <span className="td-seg" data-target="seg">
      {on.width > 0 && <span className="td-seg__pill" style={{ width: on.width, transform: `translateX(${on.x - seg.x - 2}px)` }} />}
      <span className="td-seg__item" data-target="mode-tree">
        <GitFork size={13} />
        Tree
      </span>
      <span className="td-seg__item" data-target="mode-graph" aria-pressed>
        <Waypoints size={13} />
        Graph
      </span>
    </span>
  )
}

/** The note island on the index: the lines the Delegate adds show up here as it writes them. */
function Editor({ notes }: { notes: Record<string, string> }) {
  const mentions = mentionsOf(notes, ENTRY)
  return (
    <main className="td-island td-editor">
      <div className="td-tabs">
        <span className="td-tab" aria-selected>
          <span className="td-tab__name">{ENTRY}</span>
          <X size={11} />
        </span>
        <span className="td-tab-new"><Plus size={13} /></span>
      </div>
      <div className="td-note">
        <h1 className="td-note__title">{ENTRY}</h1>
        <div className="td-note__body">
          <Markdown text={notes[ENTRY]} notes={notes} />
        </div>
      </div>
      <section className="td-mentions">
        <h3>
          <Link2 size={12} />
          Linked mentions <span>{mentions.length}</span>
        </h3>
        <p className="td-mentions__empty">No notes link here yet.</p>
      </section>
    </main>
  )
}

/** The Delegate's floating window at the bottom right (DelegateWindow, DelegateIsland): header, the conversation, the message box. */
function Delegate({ s }: { s: S }) {
  return (
    <section className="td-dg" aria-label="Delegate" data-open={s.open || undefined}>
      <header className="td-dg__head">
        <h2 className="td-dg__title">
          Delegate
          <span className="td-dg__project">
            <span className="td-pmark">F</span>
            {PROJECT}
          </span>
        </h2>
        <span className="td-tool"><History size={14} /></span>
        <span className="td-tool" data-target="new-chat" data-pressed={s.pressed === 'new-chat' || undefined}>
          <SquarePen size={14} />
        </span>
        <span className="td-tool" data-target="close" data-pressed={s.pressed === 'close' || undefined}>
          <X size={14} />
        </span>
      </header>
      <div className="td-dg__scroll">{s.step === 'empty' ? <Empty s={s} /> : <Conversation s={s} />}</div>
      <Composer s={s} />
    </section>
  )
}

/** The Delegate closed (DelegateWindow's launcher): a pill with its shortcut, where the window folds into. */
function Launcher({ s }: { s: S }) {
  return (
    <span className="td-launcher" data-target="launcher" data-shown={!s.open || undefined} data-pressed={s.pressed === 'launcher' || undefined}>
      Delegate
      <span className="td-keys">
        <kbd>⌘</kbd>
        <kbd>J</kbd>
      </span>
    </span>
  )
}

/** DelegateEmpty, for a project's skills (copy.ts's maps intro). */
function Empty({ s }: { s: S }) {
  return (
    <div className="td-dg-empty">
      <h3>What should agents know?</h3>
      <p>Ask it about this project’s skills and notes. It finds and reads them, writes and links new ones, and points out gaps, orphans and duplicates. Anything it changes can be undone.</p>
      <div className="td-dg-empty__examples">
        {EXAMPLES.map((text, i) => (
          <span className="td-dg-empty__example" data-target={`example-${i}`} data-hover={s.hover === `example-${i}` || undefined} key={text}>
            {text}
            <ArrowUpRight size={12} />
          </span>
        ))}
      </div>
    </div>
  )
}

function Conversation({ s }: { s: S }) {
  const working = (step: Step) => s.step === step && <Working activity={s.activity} />
  return (
    <div className="td-dg__messages">
      <Mine>{ASK}</Mine>
      {working('asked')}
      {reached(s, 'checked') && <Reply text={checkReply(MAP)} />}
      {reached(s, 'yes') && <Mine>{YES}</Mine>}
      {working('yes')}
      {reached(s, 'proposed') && (
        <Reply text={`Three notes would cover what ${MAP} is missing. Untick any you don’t want.`}>
          <Proposal s={s} />
        </Reply>
      )}
      {reached(s, 'adding') && (
        <Mine>
          <strong>Add branch</strong> · A branch for {MAP}
        </Mine>
      )}
      {working('adding')}
      {reached(s, 'added') && (
        <Reply text={`Added ${listed(BRANCH.map((note) => note.title), 'and')}, linked from the index. Each links back to the notes it builds on.`}>
          <Changes s={s} />
        </Reply>
      )}
    </div>
  )
}

/** Yours, on the right. */
function Mine({ children }: { children: ReactNode }) {
  return (
    <div className="td-dg-msg td-dg-msg--user">
      <p className="td-dg-msg__bubble">{children}</p>
    </div>
  )
}

/** The Delegate's: its byline, the text, then what came with it (a snippet, its changes). */
function Reply({ text, children }: { text: string; children?: ReactNode }) {
  return (
    <article className="td-dg-msg">
      <header className="td-dg-msg__byline">
        <Mark />
        <span className="td-dg-msg__name">Delegate</span>
        <span className="td-dg-msg__time">just now</span>
      </header>
      <p className="td-dg-msg__body">{text}</p>
      {children}
    </article>
  )
}

/** DelegateWorking: its mark, pulsing, and the current step. */
function Working({ activity }: { activity: string }) {
  return (
    <div className="td-dg-msg">
      <header className="td-dg-msg__byline">
        <Mark live />
        <span className="td-dg-activity">
          <span key={activity}>{activity}</span>
        </span>
      </header>
    </div>
  )
}

/** The Delegate's mark (DelegateMark): a dot where an avatar would be, green and pulsing while it works. */
function Mark({ live }: { live?: boolean }) {
  return <span className="td-dg-mark" data-live={live || undefined} aria-hidden />
}

/** The branch as a checklist snippet (Snippet.css): every note ticked, then just the buttons, Add branch and Not now. Once answered, its foot says so. */
function Proposal({ s }: { s: S }) {
  const answered = reached(s, 'adding')
  return (
    <div className="td-sn" data-answered={answered || undefined}>
      <header className="td-sn__head">A branch for {MAP}</header>
      <div className="td-sn__body">
        <div className="td-sn__section">
          <span>New notes, linked from the index</span>
          <span>Clear all</span>
        </div>
        <div className="td-sn__rows">
          {BRANCH.map((note) => (
            <span className="td-sn__row" key={note.name}>
              <span className="td-sn__box">
                <Check size={10} />
              </span>
              <span className="td-sn__text">
                <span>{note.title}</span>
                <span className="td-sn__detail">{note.detail}</span>
              </span>
            </span>
          ))}
        </div>
      </div>
      {answered ? (
        <footer className="td-sn__foot td-sn__foot--sent">
          <Check size={12} />
          You chose <strong>Add branch</strong>
        </footer>
      ) : (
        <footer className="td-sn__foot">
          <span className="td-btn td-btn--primary" data-target="add-branch" data-pressed={s.pressed === 'add-branch' || undefined}>
            Add branch <span className="td-kbd">⌘↩</span>
          </span>
          <span className="td-btn td-btn--secondary">Not now</span>
        </footer>
      )}
    </div>
  )
}

/** ChangeRows: one row per change with Undo on hover; an undone change is struck through. */
function Changes({ s }: { s: S }) {
  return (
    <ul className="td-dg-changes">
      {CHANGES.map((summary, i) => {
        const undone = i >= CHANGES.length - s.undone
        return (
          <li className="td-dg-change" data-target={`change-${i}`} data-muted={undone || undefined} key={summary}>
            <span className="td-dg-change__icon">{undone ? <Undo2 size={12} /> : <Check size={12} />}</span>
            <span className="td-dg-change__summary">{summary}</span>
            {undone ? (
              <span className="td-dg-change__state">Undone</span>
            ) : (
              <span className="td-dg-change__undo" data-shown={s.hover === `change-${i}` || undefined} data-pressed={s.pressed === `undo-${i}` || undefined}>
                <Undo2 size={12} />
                Undo
              </span>
            )}
          </li>
        )
      })}
    </ul>
  )
}

/** DelegateComposer: the message box, its tools and the send button. */
function Composer({ s }: { s: S }) {
  const working = s.step === 'asked' || s.step === 'yes' || s.step === 'adding'
  return (
    <div className="td-dg-composer">
      <div className="td-dg-composer__box" data-target="composer" data-focus={s.typing || undefined}>
        <p className="td-dg-composer__input">
          {s.draft ? s.draft : <span className="td-dg-composer__placeholder">{working ? 'Queue a message for when it finishes…' : 'Ask about your skills and notes…'}</span>}
          {s.typing && <span className="td-caret" />}
        </p>
        <div className="td-dg-composer__bar">
          <span className="td-dg-composer__tools">
            <span className="td-tool"><Paperclip size={14} /></span>
            <span className="td-tool"><Mic size={14} /></span>
            <span className="td-dg-model">
              Sonnet 5.5 · High
              <ChevronDown size={12} />
            </span>
          </span>
          <span className="td-dg-send" data-filled={s.draft ? true : undefined}>
            <ArrowUp size={14} />
          </span>
        </div>
      </div>
    </div>
  )
}

type Block = { kind: 'h2' | 'p'; text: string } | { kind: 'ul' | 'ol'; items: string[] }

/** A note's lines as blocks: headings, paragraphs, and runs of list items. */
function blocksOf(text: string): Block[] {
  const blocks: Block[] = []
  for (const line of text.split('\n')) {
    const heading = line.match(/^# (.*)/)
    const item = line.match(/^(-|\d+\.) (.*)/)
    const last = blocks[blocks.length - 1]
    if (heading) blocks.push({ kind: 'h2', text: heading[1] })
    else if (item) {
      const kind = item[1] === '-' ? 'ul' : 'ol'
      if (last && 'items' in last && last.kind === kind) last.items.push(item[2])
      else blocks.push({ kind, items: [item[2]] })
    } else if (line.trim()) blocks.push({ kind: 'p', text: line })
  }
  return blocks
}

/** The note as the editor's live preview reads it: headings, lists, paragraphs. A line the Delegate added fades in. */
function Markdown({ text, notes }: { text: string; notes: Record<string, string> }) {
  return (
    <>
      {blocksOf(text).map((b, i) => {
        if ('text' in b) {
          const Block = b.kind
          return <Block key={i}>{inline(b.text, notes)}</Block>
        }
        const List = b.kind
        return (
          <List key={i}>
            {b.items.map((item) => (
              <li key={item}>{inline(item, notes)}</li>
            ))}
          </List>
        )
      })}
    </>
  )
}

/** Inline markdown: `code`, **bold** and [[links]] (underlined, or dashed when the note doesn't exist). */
function inline(text: string, notes: Record<string, string>): ReactNode[] {
  return text.split(/(`[^`]+`|\*\*[^*]+\*\*|\[\[[^\]]+\]\])/g).map((part, i) => {
    if (part.startsWith('`')) return <code key={i}>{part.slice(1, -1)}</code>
    if (part.startsWith('**')) return <strong key={i}>{part.slice(2, -2)}</strong>
    if (part.startsWith('[[')) {
      const name = part.slice(2, -2)
      return (
        <span key={i} className="td-wl" data-missing={!(name in notes) || undefined}>
          {name}
        </span>
      )
    }
    return part
  })
}

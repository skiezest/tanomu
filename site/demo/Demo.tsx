import { useMemo, type ReactNode } from 'react'
import { ArrowDownUp, ArrowLeft, ArrowRight, ChevronDown, ChevronLeft, ChevronsDownUp, FilePlus2, Focus, FolderPlus, GitFork, Link2, Minus, PanelLeft, PanelRight, Plus, Search, SlidersHorizontal, Waypoints, X } from '../../src/renderer/src/ds/icons'
import { GraphCanvas, type GraphCanvasHandle } from '../../src/renderer/src/features/maps/graph/GraphCanvas'
import type { GraphDisplay, GraphForces } from '../../src/renderer/src/features/maps/graph/engine'
import { Stage, type Act, type Point, type Rect } from '../../src/renderer/src/features/welcome/kit'
import { ENTRY, NOTES, completions, graphOf, mentionsOf, withLine } from './notes'
import './demo.css'

// The landing page's demo: Tanomu's maps, playing on their own. Nobody can
// click it; it shows what the tree and the graph do.
//
// Beats: you write a [[link]] in architecture, picking the note from the
// autocompletion, and offline-sync (a note nothing linked to) joins the tree
// beside networking. The panel turns into a graph; hovering architecture
// lights the notes it touches; pulling offline-sync drags its links along.
// Back as a tree, offline-sync opens from its node, and its Linked mentions
// show where the link came from. Following that mention back and undoing the
// line sends offline-sync to the edge of the tree again, which is the start.
//
// The graph is the app's own (GraphCanvas and its engine, the same forces,
// tree layout and drawing); the script moves it through the engine's scripted
// pointer. The rest is the app's markup and styles at its real sizes, laid
// out as the app's window is: the traffic lights where the app has them, the
// maps sidebar, the note and the graph.

type Mode = 'tree' | 'graph'

type S = {
  /** The note in the active tab. */
  open: string
  /** The caret is in the line being written. */
  editing: boolean
  /** The new last line of architecture, as far as it is typed. */
  line: string
  mode: Mode
}

const WRITTEN_IN = 'architecture'
const TYPED = 'Without a connection, see [[off'
const LINKED = 'Without a connection, see [[offline-sync]]'

const initial: S = { open: WRITTEN_IN, editing: false, line: '', mode: 'tree' }
const poster: S = { open: WRITTEN_IN, editing: false, line: LINKED, mode: 'graph' }

// The window at its design size, a little taller than the app's (main/window.ts, 1320×860) so the
// graph has room in the hero's column; the stage scales it to fit. Under 600px of column (phones)
// it's a narrower window with the note above the graph and no sidebar.
const W = 1000
const H = 720
// The open map, as the sidebar names it.
const MAP = 'iOS playbook'
const COMPACT = { below: 600, width: 600, height: 780 }
const REST = { at: 'rest', x: 0.5, y: 0.5 }

// The app's defaults (graph/settings.ts)
const FORCES: GraphForces = { center: 0.5, repel: 10, link: 1, distance: 80 }
const DISPLAY: GraphDisplay = { nodeSize: 1, linkThickness: 1, textFade: 0.7 }
const ROOTS = [ENTRY]
const noop = () => {}

// One demo per page: the script reaches the graph through this.
const graph: { current: GraphCanvasHandle | null } = { current: null }

/** A node's centre, in stage pixels. */
function nodeAt(a: Act<S>, id: string): Point {
  const c = a.rect('graph-canvas')
  const p = graph.current?.pointOf(id)
  return p ? { x: c.x + p.x, y: c.y + p.y } : { x: c.x + c.width / 2, y: c.y + c.height / 2 }
}

/** The cursor, as the canvas's pointer: the engine hovers, grabs and pulls exactly as it does for a mouse. */
function pointer(a: Act<S>, type: 'down' | 'move' | 'up' | 'leave', at: Point) {
  const c = a.rect('graph-canvas')
  graph.current?.pointer(type, at.x - c.x, at.y - c.y)
}

async function script(a: Act<S>) {
  const feel = (at: Point) => pointer(a, 'move', at)
  await a.wait(700)

  // 1. Write a link: [[ offers the map's notes, and the one picked joins the tree
  a.mark('link')
  await a.move({ at: 'note-end', x: 0.03, y: 0.5 })
  await a.click()
  await a.set({ editing: true })
  await a.wait(300)
  await a.type('line', TYPED, { interval: 42 })
  await a.wait(600)
  await a.key('enter')
  await a.set({ line: LINKED })
  await a.move(REST)
  await a.wait(1500)

  // 2. The same notes as a graph
  a.mark('graph')
  await a.click('mode-graph')
  await a.set({ mode: 'graph', editing: false })
  await a.wait(1700)

  // 3. Hovering a note lights the notes it touches
  a.mark('hover')
  await a.move(nodeAt(a, 'architecture'), { onMove: feel })
  feel(nodeAt(a, 'architecture'))
  await a.wait(1400)

  // 4. Pull a note and its links come along
  a.mark('pull')
  const grab = nodeAt(a, 'offline-sync')
  await a.move(grab, { onMove: feel })
  pointer(a, 'down', grab)
  const c = a.rect('graph-canvas')
  const to = { x: c.x + c.width * (grab.x - c.x < c.width / 2 ? 0.78 : 0.22), y: c.y + c.height * 0.24 }
  await a.drag(to, feel)
  pointer(a, 'up', to)
  await a.wait(700)

  // 5. Back to the tree
  a.mark('tree')
  await a.move('mode-tree', { onMove: feel })
  pointer(a, 'leave', to)
  await a.click()
  await a.set({ mode: 'tree' })
  await a.wait(1400)

  // 6. Open a note from its node: Linked mentions shows who links to it
  a.mark('open')
  const node = nodeAt(a, 'offline-sync')
  await a.move(node, { onMove: feel })
  feel(node)
  await a.click()
  await a.set({ open: 'offline-sync' })
  await a.wait(1600)

  // 7. Follow the mention back, and undo the line: offline-sync is on its own again
  a.mark('undo')
  await a.move({ at: `mention-${WRITTEN_IN}`, x: 0.2, y: 0.5 }, { onMove: feel })
  pointer(a, 'leave', node)
  await a.click()
  await a.set({ open: WRITTEN_IN })
  await a.wait(600)
  await a.key('cmd+z')
  await a.set({ line: '' })
  await a.move(REST)
  await a.wait(1600)
}

export function Demo({ still }: { still?: boolean }) {
  return (
    <Stage<S>
      width={W}
      height={H}
      compact={COMPACT}
      fill
      theme="dark"
      initial={initial}
      poster={poster}
      script={still ? undefined : script}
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
  const notes = useMemo(() => withLine(NOTES, WRITTEN_IN, s.line), [s.line])
  const data = useMemo(() => graphOf(notes), [notes])
  return (
    <div className="td-window">
      <TopBar />
      <Sidebar open={s.open} notes={notes} />
      <Editor s={s} notes={notes} />
      <aside className="td-island td-graph">
        <header className="td-graph__head">
          <Segmented mode={s.mode} rect={rect} />
          <span className="td-meta">This map · {data.nodes.length} notes</span>
        </header>
        <div className="td-graph__stage" data-target="graph-canvas">
          <GraphCanvas ref={(h) => void (graph.current = h)} data={data} layout={s.mode} roots={ROOTS} activeId={s.open} forces={FORCES} display={DISPLAY} onOpen={noop} />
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
      <span className="td-rest" data-target="rest" />
    </div>
  )
}

/** The window's top bar (TopBar.css): the traffic lights, history, the project switcher, the panel buttons. */
function TopBar() {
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
        Focus app
        <ChevronDown size={12} />
      </span>
      <span className="td-tool td-bar__sidebar"><PanelLeft size={14} /></span>
      <span className="td-spacer" />
      <span className="td-bar__trail">
        <span className="td-tool"><Search size={14} /></span>
        <span className="td-tool" data-on><PanelRight size={14} /></span>
      </span>
    </header>
  )
}

/** The maps sidebar (MapsSidebar.css, FileTree.css), on the window's glass: the way back to every map, then the map's notes. */
function Sidebar({ open, notes }: { open: string; notes: Record<string, string> }) {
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
            <span className="td-file" aria-current={name === open || undefined} key={name}>
              {name}
            </span>
          ))}
      </div>
    </nav>
  )
}

/** Tree or Graph, with the pill under the one chosen (Controls.css). */
function Segmented({ mode, rect }: { mode: Mode; rect: (name: string) => Rect }) {
  const seg = rect('seg')
  const on = rect(`mode-${mode}`)
  return (
    <span className="td-seg" data-target="seg">
      {on.width > 0 && <span className="td-seg__pill" style={{ width: on.width, transform: `translateX(${on.x - seg.x - 2}px)` }} />}
      <span className="td-seg__item" data-target="mode-tree" aria-pressed={mode === 'tree'}>
        <GitFork size={13} />
        Tree
      </span>
      <span className="td-seg__item" data-target="mode-graph" aria-pressed={mode === 'graph'}>
        <Waypoints size={13} />
        Graph
      </span>
    </span>
  )
}

/** The note island: tabs, the title, the note as the editor shows it, and its Linked mentions. */
function Editor({ s, notes }: { s: S; notes: Record<string, string> }) {
  const body = NOTES[s.open]
  const mentions = mentionsOf(notes, s.open)
  return (
    <main className="td-island td-editor">
      <div className="td-tabs">
        <span className="td-tab">{ENTRY}</span>
        <span className="td-tab" aria-selected>
          <span className="td-tab__name">{s.open}</span>
          <X size={11} />
        </span>
        <span className="td-tab-new"><Plus size={13} /></span>
      </div>
      <div className="td-note" key={s.open}>
        <h1 className="td-note__title">{s.open}</h1>
        <div className="td-note__body" data-cursor="ibeam">
          <Markdown text={body} notes={notes} />
          {s.open === WRITTEN_IN && <Line s={s} notes={notes} />}
        </div>
      </div>
      <section className="td-mentions">
        <h3>
          <Link2 size={12} />
          Linked mentions <span>{mentions.length}</span>
        </h3>
        {mentions.length ? (
          mentions.map((m) => (
            <span className="td-mention" key={m.note} data-target={`mention-${m.note}`}>
              <b>{m.note}</b>
              <span>{m.line}</span>
            </span>
          ))
        ) : (
          <p className="td-mentions__empty">No notes link here yet.</p>
        )}
      </section>
    </main>
  )
}

/** The line being written: plain while a [[ is open (with its completions under it), a link once closed. */
function Line({ s, notes }: { s: S; notes: Record<string, string> }) {
  const offer = s.editing ? completions(notes, WRITTEN_IN, s.line) : null
  const caret = s.editing && <span className="td-caret" />
  if (!offer)
    return (
      <p className="td-line" data-target="note-end">
        {inline(s.line, notes)}
        {caret}
      </p>
    )
  const at = s.line.lastIndexOf('[[')
  return (
    <p className="td-line" data-target="note-end">
      {s.line.slice(0, at)}
      <span className="td-raw">
        [[{offer.query}
        {caret}
        {offer.names.length > 0 && (
          <span className="td-complete" role="listbox">
            {offer.names.map((name, i) => (
              <span className="td-complete__item" role="option" aria-selected={i === 0} key={name}>
                <span className="td-complete__label">{matched(name, offer.query)}</span>
              </span>
            ))}
          </span>
        )}
      </span>
    </p>
  )
}

function matched(name: string, query: string): ReactNode {
  const at = query ? name.toLowerCase().indexOf(query.toLowerCase()) : -1
  if (at < 0) return name
  return (
    <>
      {name.slice(0, at)}
      <b>{name.slice(at, at + query.length)}</b>
      {name.slice(at + query.length)}
    </>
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

/** The note as the editor's live preview reads it: headings, lists, paragraphs. */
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
            {b.items.map((item, j) => (
              <li key={j}>{inline(item, notes)}</li>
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

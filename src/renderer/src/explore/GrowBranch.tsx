import { Check, ChevronRight, Plus } from '@/ds/icons'
import { Collapse, Roll, Stage, Window, type Act } from '@/features/welcome/kit'
import { AgentMark, Edge, Node, graph, type NodeState } from './graph'

// The Delegate grows a new branch of a map.
//
// Beats: the Delegate reads the map (the notes it opens light one after
// another, the way a car's world view lights only what it is looking at); it
// posts what it found and proposes a branch, which appears on the graph as
// ghost notes on dashed links; you accept; the ghosts become notes, one link
// at a time, and the map's count rolls. The payoff holds with the new branch
// lit and the rest of the map quiet. Then the proposal is put away, the branch
// settles to grey with the rest, and the loop starts over on a fresh map.
//
// Real strings: the crumbs, the note count, the labelled notes, the
// Delegate's finding and its proposal. Everything else is placeholder.

type S = {
  reading: number
  status: number
  proposed: boolean
  accepted: boolean
  grown: number
  settled: boolean
  leaving: boolean
}

const READ = ['vision', 'delegate', 'mindmaps', 'f-a', 'f-g'] as const
const STATUS = ['Reading Tanomu knowledge', 'Reading 29 notes', 'Found a gap']
const BRANCH = ['library', 'librarian', 'freshness', 'proposals'] as const

const initial: S = { reading: -1, status: 0, proposed: false, accepted: false, grown: 0, settled: false, leaving: false }
const poster: S = { reading: -1, status: 2, proposed: true, accepted: true, grown: BRANCH.length, settled: false, leaving: false }

// The Scop knowledge map, in the window body's coordinates
const MAP = graph(
  [
    { id: 'readme', x: 210, y: 236, label: 'README', hub: true },
    { id: 'vision', x: 118, y: 156, label: 'vision' },
    { id: 'delegate', x: 330, y: 172, label: 'delegate' },
    { id: 'mindmaps', x: 345, y: 292, label: 'mind maps' },
    { id: 'f-a', x: 262, y: 98 },
    { id: 'f-b', x: 176, y: 88 },
    { id: 'f-c', x: 58, y: 206 },
    { id: 'f-d', x: 92, y: 284 },
    { id: 'f-e', x: 40, y: 330 },
    { id: 'f-f', x: 150, y: 352 },
    { id: 'f-g', x: 432, y: 236 },
    { id: 'f-h', x: 252, y: 372 },
    { id: 'f-i', x: 404, y: 372 },
    { id: 'f-j', x: 470, y: 318 },
    { id: 'f-k', x: 110, y: 420 },
    { id: 'f-l', x: 306, y: 428 },
    { id: 'library', x: 424, y: 112, label: 'Library', hub: true },
    { id: 'librarian', x: 486, y: 34, label: 'librarian' },
    { id: 'freshness', x: 528, y: 64, label: 'freshness' },
    { id: 'proposals', x: 476, y: 168, label: 'proposals' },
  ],
  [
    ['readme', 'vision'],
    ['readme', 'delegate'],
    ['readme', 'mindmaps'],
    ['readme', 'f-d'],
    ['readme', 'f-f'],
    ['readme', 'f-a'],
    ['readme', 'f-c'],
    ['readme', 'f-h'],
    ['vision', 'f-b'],
    ['vision', 'f-c'],
    ['delegate', 'f-a'],
    ['delegate', 'f-g'],
    ['delegate', 'mindmaps'],
    ['mindmaps', 'f-g'],
    ['mindmaps', 'f-j'],
    ['mindmaps', 'f-i'],
    ['f-d', 'f-e'],
    ['f-f', 'f-k'],
    ['f-h', 'f-l'],
  ],
)

// The proposed branch: how each new link joins, in the order it grows
const GROW: [string, string][] = [
  ['library', 'mindmaps'],
  ['library', 'delegate'],
  ['library', 'librarian'],
  ['library', 'freshness'],
  ['library', 'proposals'],
]

const REST = { at: 'rest', x: 0.5, y: 0.5 }

async function script(a: Act<S>) {
  await a.wait(500)

  // 1. The Delegate reads the map: each note it opens lights, then dims
  a.mark('read')
  for (let i = 0; i < READ.length; i++) {
    await a.set({ reading: i, status: i === 0 ? 0 : 1 })
    await a.wait(420)
  }
  await a.set({ reading: -1, status: 2 })
  await a.wait(500)

  // 2. It proposes a branch: the message lands and the ghosts appear
  a.mark('propose')
  await a.set({ proposed: true })
  await a.wait(1500)

  // 3. You accept
  a.mark('accept')
  await a.move({ at: 'accept', x: 0.5, y: 0.5 })
  await a.wait(200)
  await a.click()
  await a.set({ accepted: true })

  // 4. The ghosts become notes, one link at a time
  for (let i = 1; i <= BRANCH.length; i++) {
    await a.set({ grown: i })
    await a.wait(140)
  }
  await a.move(REST)
  a.mark('payoff')
  await a.wait(2600)

  // The proposal is put away and the new branch settles in with the rest
  a.mark('exit')
  await a.set({ leaving: true })
  await a.wait(500)
  await a.set({ settled: true })
  await a.wait(900)
  await a.snap({ ...initial })
}

export function GrowBranch({ theme, still }: { theme: 'light' | 'dark'; still?: boolean }) {
  return (
    <Stage<S> width={960} height={520} theme={theme} initial={initial} poster={poster} script={still ? undefined : script} cursor={{ at: REST }} className="xp xp-grow">
      {(s) => <Scene s={s} />}
    </Stage>
  )
}

function nodeState(s: S, id: string): NodeState {
  const branch = BRANCH.indexOf(id as (typeof BRANCH)[number])
  if (branch >= 0) {
    if (!s.proposed) return 'gone'
    if (s.grown > branch) return s.settled ? 'rest' : 'new'
    return 'ghost'
  }
  if (s.reading >= 0) return READ[s.reading] === id ? 'lit' : 'rest'
  // While the new branch is lit, the rest of the map steps back
  if (s.grown > 0 && !s.settled) return 'dim'
  return 'rest'
}

function edgeState(s: S, [a, b]: [string, string]): NodeState {
  const grow = GROW.findIndex(([x, y]) => x === a && y === b)
  if (grow >= 0) {
    if (!s.proposed) return 'gone'
    // The two links into the map grow with the hub, the rest with their note
    const at = Math.max(0, grow - 1)
    if (s.grown > at) return s.settled ? 'rest' : 'new'
    return 'ghost'
  }
  return s.grown > 0 && !s.settled ? 'dim' : 'rest'
}

function Scene({ s }: { s: S }) {
  const count = 29 + s.grown
  const lead = (
    <div className="xp-crumbs">
      <span className="xp-crumbs__muted">Tanomu</span>
      <ChevronRight size={12} className="xp-crumbs__sep" />
      <span className="xp-crumbs__muted">Maps</span>
      <ChevronRight size={12} className="xp-crumbs__sep" />
      <span>Tanomu knowledge</span>
    </div>
  )
  const toolbar = (
    <span className="xp-count">
      <Roll>{`${count} notes`}</Roll>
    </span>
  )
  return (
    <>
      <Window lead={lead} toolbar={toolbar} className="xp-win" body={{ className: 'xp-canvas' }}>
        <svg className="xg" width="1000" height="522" viewBox="0 0 1000 522" aria-hidden>
          {MAP.edges.map((e, i) => (
            <Edge key={i} a={MAP.at(e[0])} b={MAP.at(e[1])} state={edgeState(s, e)} />
          ))}
          {GROW.map((e, i) => (
            <Edge key={`g${i}`} a={MAP.at(e[0])} b={MAP.at(e[1])} state={edgeState(s, e)} i={i} />
          ))}
          {MAP.nodes.map((n, i) => (
            <Node key={n.id} n={n} state={nodeState(s, n.id)} i={Math.max(0, BRANCH.indexOf(n.id as (typeof BRANCH)[number])) || i % 3} />
          ))}
        </svg>
        <span className="xp-rest" data-target="rest" />
      </Window>
      <Delegate s={s} />
    </>
  )
}

// The floating Delegate, as the app shows it at the bottom right
function Delegate({ s }: { s: S }) {
  return (
    <aside className="xp-delegate" data-leaving={s.leaving || undefined}>
      <header className="xp-delegate__head">
        <AgentMark />
        <span className="xp-delegate__name">Delegate</span>
      </header>
      <div className="xp-delegate__feed">
        <div className="xp-bubble">Anything missing from our maps?</div>
        <div className="xp-status" data-done={s.status === 2 || undefined}>
          <span className="xp-status__dot" />
          <Roll>{STATUS[s.status]!}</Roll>
        </div>
        <Collapse open={s.proposed} reveal="drop" from="below">
          <div className="xp-proposal">
            <p className="xp-proposal__why">Five tasks this week asked who keeps the skills library. No note covers it.</p>
            <div className="xp-proposal__card">
              <div className="xp-proposal__title">Grow a Library branch</div>
              <ul className="xp-proposal__notes">
                {BRANCH.map((name, i) => (
                  <li key={name} className="xp-proposal__note" data-done={s.grown > i || undefined}>
                    <span className="xp-proposal__mark">
                      <Plus size={12} className="xp-proposal__plus" />
                      <Check size={12} className="xp-proposal__check" />
                    </span>
                    {name}.md
                  </li>
                ))}
              </ul>
              <div className="xp-proposal__actions">
                <span className="xp-button xp-button--primary" data-target="accept" data-cursor="pointer" data-done={s.accepted || undefined}>
                  <Roll>{s.accepted ? 'Added' : 'Accept'}</Roll>
                  <kbd className="xp-kbd">
                    <span className="xp-kbd__key">↵</span>
                    <Check size={12} className="xp-kbd__done" />
                  </kbd>
                </span>
                <span className="xp-button" data-gone={s.accepted || undefined}>
                  Dismiss
                </span>
              </div>
            </div>
          </div>
        </Collapse>
      </div>
      <div className="xp-composer">
        <span className="xp-composer__hint">What needs doing?</span>
      </div>
    </aside>
  )
}

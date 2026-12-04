import { ChevronRight } from '@/ds/icons'
import { Collapse, Roll, Stage, Window, type Act } from '@/features/welcome/kit'
import { AgentMark, Edge, Node, Pulse, graph, type NodeState } from './graph'

// The map as a world view: a running agent lights the notes it reads.
//
// The Roadster draws the car as a grey wireframe on a dotted floor and lights
// only the part you touch; FSD draws the street grey and colours only what the
// car reacts to. Here the map stays grey and a task's agent leaves a lit trail:
// a dot runs along each link it follows, each note it opens lights and then
// steps down to a trail. One note it opens is stale, the only colour on screen,
// and the strip at the foot (Track Mode's telemetry, in Scop's mono numerals)
// counts what it read. The payoff holds on the trail and the stale note. Then
// the run ends, the trail fades and the loop starts over.
//
// Real strings: the crumbs, the task, the labelled notes, the strip's labels
// and the stale reason. The unlabelled notes are placeholder.

type S = {
  running: boolean
  /** How many notes of PATH the agent has opened. */
  read: number
  /** Index into PATH of the link a pulse is running along, or -1. */
  pulse: number
  stale: boolean
  fading: boolean
}

const PATH = ['readme', 'delegate', 'mindmaps', 'worktrees'] as const
const TOKENS = ['0', '2.1k', '4.8k', '7.3k', '9.6k']

const initial: S = { running: false, read: 0, pulse: -1, stale: false, fading: false }
const poster: S = { running: true, read: PATH.length, pulse: -1, stale: true, fading: false }

const MAP = graph(
  [
    { id: 'readme', x: 300, y: 186, label: 'README', hub: true },
    { id: 'vision', x: 196, y: 104, label: 'vision' },
    { id: 'delegate', x: 438, y: 126, label: 'delegate' },
    { id: 'mindmaps', x: 520, y: 238, label: 'mind maps' },
    { id: 'worktrees', x: 650, y: 172, label: 'worktrees' },
    { id: 'shipping', x: 392, y: 294, label: 'shipping' },
    { id: 'f-a', x: 330, y: 60 },
    { id: 'f-b', x: 110, y: 172 },
    { id: 'f-c', x: 150, y: 272 },
    { id: 'f-d', x: 238, y: 320 },
    { id: 'f-e', x: 560, y: 62 },
    { id: 'f-f', x: 610, y: 316 },
    { id: 'f-g', x: 740, y: 96 },
    { id: 'f-h', x: 672, y: 52 },
    { id: 'f-i', x: 70, y: 88 },
    { id: 'f-j', x: 486, y: 368 },
    { id: 'f-k', x: 830, y: 162 },
    { id: 'f-l', x: 310, y: 376 },
  ],
  [
    ['readme', 'vision'],
    ['readme', 'delegate'],
    ['readme', 'shipping'],
    ['readme', 'f-a'],
    ['readme', 'f-c'],
    ['readme', 'f-d'],
    ['vision', 'f-b'],
    ['vision', 'f-i'],
    ['delegate', 'mindmaps'],
    ['delegate', 'f-a'],
    ['delegate', 'f-e'],
    ['mindmaps', 'worktrees'],
    ['mindmaps', 'shipping'],
    ['mindmaps', 'f-f'],
    ['worktrees', 'f-g'],
    ['worktrees', 'f-h'],
    ['f-g', 'f-k'],
    ['shipping', 'f-j'],
    ['f-d', 'f-l'],
  ],
)

async function script(a: Act<S>) {
  await a.wait(600)

  // 1. A task's agent starts: its chip lands on the map
  a.mark('start')
  await a.set({ running: true })
  await a.wait(500)

  // 2. It opens the entry note, then follows links: a dot runs along each one
  a.mark('read')
  await a.set({ read: 1 })
  await a.wait(700)
  for (let i = 1; i < PATH.length; i++) {
    await a.set({ pulse: i - 1 })
    await a.wait(360)
    await a.set({ pulse: -1, read: i + 1 })
    await a.wait(i === PATH.length - 1 ? 200 : 700)
  }

  // 3. The last note it opened is stale: the one colour on screen
  a.mark('stale')
  await a.set({ stale: true })
  a.mark('payoff')
  await a.wait(2800)

  // The run ends: the trail fades back into the map
  a.mark('exit')
  await a.set({ fading: true })
  await a.wait(600)
  await a.snap({ ...initial })
  await a.wait(200)
}

export function WorldView({ theme, still }: { theme: 'light' | 'dark'; still?: boolean }) {
  return (
    <Stage<S> width={960} height={520} theme={theme} initial={initial} poster={poster} script={still ? undefined : script} className="xp xp-world">
      {(s) => <Scene s={s} />}
    </Stage>
  )
}

function nodeState(s: S, id: string): NodeState {
  if (s.fading) return 'rest'
  const at = PATH.indexOf(id as (typeof PATH)[number])
  if (id === 'worktrees' && s.stale) return 'stale'
  if (at >= 0 && at < s.read) return at === s.read - 1 && s.pulse < 0 ? 'lit' : 'trail'
  return s.read > 0 ? 'dim' : 'rest'
}

function edgeState(s: S, [a, b]: [string, string]): NodeState {
  if (s.fading) return 'rest'
  const i = PATH.indexOf(a as (typeof PATH)[number])
  if (i >= 0 && PATH[i + 1] === b && s.read > i + 1) return 'trail'
  return s.read > 0 ? 'dim' : 'rest'
}

function Scene({ s }: { s: S }) {
  const lead = (
    <div className="xp-crumbs">
      <span className="xp-crumbs__muted">Tanomu</span>
      <ChevronRight size={12} className="xp-crumbs__sep" />
      <span className="xp-crumbs__muted">Maps</span>
      <ChevronRight size={12} className="xp-crumbs__sep" />
      <span>Tanomu knowledge</span>
    </div>
  )
  const opened = s.read > 0 ? MAP.at(PATH[s.read - 1]!).label! : ''
  return (
    <Window lead={lead} className="xp-win" body={{ className: 'xp-canvas xw-canvas' }}>
      <svg className="xg" width="1000" height="522" viewBox="0 0 1000 522" aria-hidden>
        {MAP.edges.map((e, i) => (
          <Edge key={i} a={MAP.at(e[0])} b={MAP.at(e[1])} state={edgeState(s, e)} />
        ))}
        {PATH.slice(1).map((id, i) => (
          <Pulse key={id} a={MAP.at(PATH[i]!)} b={MAP.at(id)} run={s.pulse === i} />
        ))}
        {MAP.nodes.map((n) => (
          <Node key={n.id} n={n} state={nodeState(s, n.id)} />
        ))}
      </svg>

      {/* Registration ticks at the corners of the drawn area: marginalia that carry the map's real extent */}
      <span className="xw-tick xw-tick--tl" />
      <span className="xw-tick xw-tick--br" />

      <div className="xw-task" data-shown={s.running || undefined}>
        <AgentMark size={14} />
        <span className="xw-task__key">SCP-51</span>
        <span className="xw-task__title">Explore a skills-library role</span>
        <span className="xw-task__dot" data-done={s.fading || undefined} />
      </div>

      <div className="xw-flag-at">
        <Collapse open={s.stale && !s.fading} reveal="drop">
          <div className="xw-flag">
            <span className="xw-flag__dot" />
            <span className="xw-flag__name">worktrees</span>
            <span className="xw-flag__why">The code it describes changed 14 times since its last review</span>
          </div>
        </Collapse>
      </div>

      <footer className="xw-strip" data-shown={s.running || undefined}>
        <Cell label="Opened">
          <Roll>{opened || '—'}</Roll>
        </Cell>
        <Cell label="Notes read">
          <Roll>{`${s.read} / 29`}</Roll>
        </Cell>
        <Cell label="Links followed">
          <Roll>{String(Math.max(0, s.read - 1))}</Roll>
        </Cell>
        <Cell label="Context">
          <Roll>{TOKENS[s.read]!}</Roll>
        </Cell>
        <span className="xw-strip__bars" aria-hidden>
          {PATH.map((id, i) => (
            <span key={id} className="xw-strip__bar" data-on={i < s.read || undefined} data-stale={(id === 'worktrees' && s.stale) || undefined} />
          ))}
        </span>
      </footer>
    </Window>
  )
}

function Cell({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <span className="xw-cell">
      <span className="xw-cell__label">{label}</span>
      <span className="xw-cell__value">{children}</span>
    </span>
  )
}

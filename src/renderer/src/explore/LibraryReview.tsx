import { Check, ChevronRight } from '@/ds/icons'
import { Bar, Collapse, Roll, Stage, Window, type Act } from '@/features/welcome/kit'
import { AgentMark } from './graph'

// The library keeper's morning review: the Delegate's proposals for the whole
// library in one list, worked through from the keyboard.
//
// Beats: a merge is selected, its preview shows two notes that say the same
// thing; ↵ accepts and the two dots slide into one, then the row leaves and
// the count rolls. A stale note is next, its preview a one-line diff against
// the code that changed; ↵ accepts and the diff settles. An unused note is
// next; ⌫ keeps it, and the Delegate says it won't suggest that again. The
// payoff holds on the one proposal left. Then the night's batch arrives and
// the list fills again.
//
// Real strings: the crumbs, the count, the four proposals and the preview of
// the selected one. Other rows are placeholder.

type Kind = 'merge' | 'refresh' | 'gap' | 'prune'
type S = { done: number; merged: boolean; striking: boolean; refreshed: boolean; kept: boolean; leaving: boolean }

const ROWS: { id: Kind; kind: string; title: string; why: string }[] = [
  { id: 'merge', kind: 'Merge', title: 'release-checklist and shipping', why: 'The same 9 steps in two notes' },
  { id: 'refresh', kind: 'Refresh', title: 'worktrees', why: 'src/main/git changed 14 times since review' },
  { id: 'prune', kind: 'Prune', title: 'openbot', why: 'No agent read it in 30 days' },
  { id: 'gap', kind: 'Gap', title: 'Connectors: OAuth', why: 'Asked in 3 task threads' },
]

const initial: S = { done: 0, merged: false, striking: false, refreshed: false, kept: false, leaving: false }
const poster: S = { done: 3, merged: true, striking: true, refreshed: true, kept: true, leaving: false }

async function script(a: Act<S>) {
  await a.wait(900)

  // 1. Merge two notes that say the same thing
  a.mark('merge')
  await a.key('enter')
  await a.set({ merged: true })
  await a.wait(1100)
  await a.set({ done: 1 })
  await a.wait(1300)

  // 2. Refresh a note the code has moved past
  a.mark('refresh')
  await a.key('enter')
  // The old line fades first, then its space closes
  await a.set({ striking: true })
  await a.wait(120)
  await a.set({ refreshed: true })
  await a.wait(1100)
  await a.set({ done: 2 })
  await a.wait(1300)

  // 3. Keep a note the Delegate wanted to prune
  a.mark('keep')
  await a.key('backspace')
  await a.set({ kept: true })
  await a.wait(1400)
  await a.set({ done: 3 })
  a.mark('payoff')
  await a.wait(2400)

  // The next night's proposals arrive: the list fills again
  a.mark('exit')
  await a.set({ leaving: true })
  await a.wait(300)
  await a.snap({ ...initial, leaving: true })
  await a.wait(60)
  await a.set({ leaving: false })
  await a.wait(400)
}

export function LibraryReview({ theme, still }: { theme: 'light' | 'dark'; still?: boolean }) {
  return (
    <Stage<S> width={960} height={520} theme={theme} initial={initial} poster={poster} script={still ? undefined : script} keys="bottom-left" className="xp xp-review">
      {(s) => <Scene s={s} />}
    </Stage>
  )
}

function Scene({ s }: { s: S }) {
  const left = ROWS.length - s.done
  const selected = ROWS[Math.min(s.done, ROWS.length - 1)]!.id
  const lead = (
    <div className="xp-crumbs">
      <span className="xp-crumbs__muted">Opal</span>
      <ChevronRight size={12} className="xp-crumbs__sep" />
      <span>Library</span>
    </div>
  )
  return (
    <Window lead={lead} className="xp-win" body={{ className: 'xr-body', 'data-leaving': s.leaving || undefined }}>
      <section className="xr-list">
        <header className="xr-list__head">
          <AgentMark size={14} />
          <span className="xr-list__title">Proposals</span>
          <span className="xr-list__count">
            <Roll>{String(left)}</Roll>
          </span>
        </header>
        {ROWS.map((r, i) => (
          <Collapse key={r.id} open={s.done <= i}>
            <div className="xr-row" data-selected={r.id === selected || undefined}>
              <span className="xr-kind" data-kind={r.id}>
                {r.kind}
              </span>
              <span className="xr-row__text">
                <span className="xr-row__title">{r.title}</span>
                <span className="xr-row__why">{r.why}</span>
              </span>
            </div>
          </Collapse>
        ))}
        {[132, 96, 118].map((w, i) => (
          <div key={i} className="xr-row xr-row--filler">
            <span className="xr-kind xr-kind--filler">
              <Bar w={28} h={5} tone={2} />
            </span>
            <span className="xr-row__text">
              <Bar w={w} h={6} tone={3} />
              <Bar w={w + 40} h={5} tone={2} />
            </span>
          </div>
        ))}
      </section>
      <section className="xr-detail">
        <Merge shown={selected === 'merge'} merged={s.merged} />
        <Refresh shown={selected === 'refresh'} striking={s.striking} refreshed={s.refreshed} />
        <Prune shown={selected === 'prune'} kept={s.kept} />
        <Gap shown={selected === 'gap'} />
      </section>
    </Window>
  )
}

type Evidence = [key: string, text: string]

function Pane({ shown, title, evidence, footer, children }: { shown: boolean; title: string; evidence: Evidence[]; footer: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="xr-pane" data-shown={shown || undefined}>
      <div className="xr-pane__title">{title}</div>
      {children}
      <div className="xr-evidence">
        <div className="xr-evidence__label">Why</div>
        {evidence.map(([key, text], i) => (
          <div key={i} className="xr-evidence__row">
            <span className="xr-evidence__key">{key}</span>
            {text ? <span className="xr-evidence__text">{text}</span> : <Bar w={120 + i * 30} h={6} tone={3} />}
          </div>
        ))}
      </div>
      <div className="xr-pane__foot">{footer}</div>
    </div>
  )
}

function Keys({ accept, dismiss, done, doneText }: { accept: string; dismiss: string; done: boolean; doneText: string }) {
  return (
    <div className="xr-keys">
      <span className="xr-key" data-done={done || undefined}>
        <kbd className="xp-kbd">↵</kbd>
        {accept}
      </span>
      <span className="xr-key">
        <kbd className="xp-kbd">⌫</kbd>
        {dismiss}
      </span>
      <span className="xr-done" data-shown={done || undefined}>
        <Check size={12} />
        {doneText}
      </span>
    </div>
  )
}

// Two notes slide into one: the shared links follow
const A = { x: 150, y: 96 }
const B = { x: 300, y: 132 }
const M = { x: 226, y: 114 }
const AROUND = [
  { x: 64, y: 176, to: 'a' },
  { x: 226, y: 28, to: 'ab' },
  { x: 392, y: 70, to: 'b' },
  { x: 250, y: 214, to: 'ab' },
  { x: 380, y: 196, to: 'b' },
] as const

function Merge({ shown, merged }: { shown: boolean; merged: boolean }) {
  const a = merged ? M : A
  const b = merged ? M : B
  const path = (p: { x: number; y: number }, q: { x: number; y: number }) => ({ d: `path('M${p.x} ${p.y}L${q.x} ${q.y}')` }) as React.CSSProperties
  return (
    <Pane
      shown={shown}
      title="Merge release-checklist into shipping"
      evidence={[['SCP-4', 'Agent read both notes, followed one'], ['SCP-21', ''], ['OPA-12', '']]}
      footer={<Keys accept="Merge" dismiss="Keep both" done={merged} doneText="Merged · 3 links updated" />}
    >
      <svg className="xg xr-merge" width="460" height="240" viewBox="0 0 460 240" aria-hidden>
        {AROUND.map((n, i) => (
          <g key={i}>
            {n.to.includes('a') && <path className="xg-edge xr-move" style={path(n, a)} />}
            {n.to.includes('b') && <path className="xg-edge xr-move" style={path(n, b)} />}
          </g>
        ))}
        {AROUND.map((n, i) => (
          <circle key={i} className="xr-dot" cx={n.x} cy={n.y} r={3} />
        ))}
        <g className="xr-move xr-node" style={{ transform: `translate(${b.x}px, ${b.y}px)` }} data-merged={merged || undefined}>
          <circle className="xr-node__halo" r={13} />
          <circle className="xr-node__dot" r={4} />
          <text className="xr-node__label xr-node__label--b" x={11} dominantBaseline="central">
            shipping
          </text>
        </g>
        <g className="xr-move xr-node" style={{ transform: `translate(${a.x}px, ${a.y}px)` }} data-merged={merged || undefined}>
          <circle className="xr-node__dot" r={4} />
          <text className="xr-node__label xr-node__label--a" x={-11} textAnchor="end" dominantBaseline="central">
            release-checklist
          </text>
        </g>
      </svg>
      <p className="xr-note">9 of 11 steps match. The other 2 move into shipping, and links to release-checklist point there.</p>
    </Pane>
  )
}

function Refresh({ shown, striking, refreshed }: { shown: boolean; striking: boolean; refreshed: boolean }) {
  return (
    <Pane
      shown={shown}
      title="Refresh worktrees"
      evidence={[['SCP-38', 'Worktrees moved under each project'], ['a41f2c9', ''], ['SCP-44', '']]}
      footer={<Keys accept="Accept" dismiss="Dismiss" done={refreshed} doneText="Updated · reviewed today" />}
    >
      <div className="xr-diff" data-done={refreshed || undefined}>
        <div className="xr-diff__line">
          <span className="xr-diff__sign" />
          <Bar w={180} h={6} tone={3} />
        </div>
        <Collapse open={!refreshed}>
          <div className="xr-diff__line xr-diff__line--del" data-striking={striking || undefined}>
            <span className="xr-diff__sign">−</span>Worktrees live in ~/.scop/worktrees/&lt;task&gt;.
          </div>
        </Collapse>
        <div className="xr-diff__line xr-diff__line--add">
          <span className="xr-diff__sign">+</span>Worktrees live in ~/.scop/worktrees/&lt;project&gt;/&lt;task&gt;.
        </div>
        <div className="xr-diff__line">
          <span className="xr-diff__sign" />
          <Bar w={220} h={6} tone={3} />
        </div>
      </div>
      <p className="xr-note">The code it describes changed in src/main/git/worktrees.ts.</p>
    </Pane>
  )
}

function Prune({ shown, kept }: { shown: boolean; kept: boolean }) {
  return (
    <Pane
      shown={shown}
      title="Prune openbot"
      evidence={[['SCP-9', 'Last read, 31 days ago'], ['runtime', 'Covers the same ground, read 40 times']]}
      footer={
        <Collapse open={kept} reveal="drop">
          <div className="xr-kept">
            <AgentMark size={14} />
            Kept. I won't suggest pruning it again for 90 days.
          </div>
        </Collapse>
      }
    >
      <div className="xr-usage">
        {[3, 2, 4, 1, 0, 0, 0, 0, 0, 0, 0, 0].map((h, i) => (
          <span key={i} className="xr-usage__bar" style={{ ['--h' as string]: h }} />
        ))}
      </div>
      <p className="xr-note">Reads per week by agents, last 12 weeks.</p>
    </Pane>
  )
}

function Gap({ shown }: { shown: boolean }) {
  return (
    <Pane
      shown={shown}
      title="Write Connectors: OAuth"
      evidence={[['SCP-56', 'Asked how connector sign-in works'], ['OPA-30', ''], ['SCP-55', '']]}
      footer={<Keys accept="Draft it" dismiss="Dismiss" done={false} doneText="" />}
    >
      <div className="xr-draft">
        <span className="xr-draft__name">connectors-oauth.md</span>
        <Bar w={220} h={6} tone={3} />
        <Bar w={260} h={6} tone={3} />
        <Bar w={180} h={6} tone={3} />
      </div>
      <p className="xr-note">A draft from SCP-56's thread, linked from connectors.</p>
    </Pane>
  )
}

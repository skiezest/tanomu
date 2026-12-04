import { useLayoutEffect, useRef, useSyncExternalStore } from 'react'
import { ChevronRight } from '@/ds/icons'
import { Avatar, Spinner, StatusIcon } from '@/ds'
import { parseSnippet, type Snippet } from '@shared/snippets'
import type { AccentName } from '@shared/types'
import { Bar, Collapse, Roll, Stage, Window, type Act } from '@/features/welcome/kit'
import { SnippetView } from './SnippetView'
import './SnippetDemo.css'

// What a snippet is for, in one loop: an agent asks with UI instead of a wall
// of text, you tick and press, and the agent carries on.
//
// Beats: the agent's message lands with its clean-up snippet; the cursor ticks
// the one folder that was left out; it presses Clean up; the snippet freezes on
// what was sent, your answer drops in below, and the agent deletes and replies.
// The payoff holds, then the exchange leaves and the next one starts.
//
// The snippet is the real SnippetView in the app's own theme, so the demo can
// never drift from what agents show. Real strings: the crumbs, the agent's
// note, the snippet and the reply. The earlier activity is placeholder.

type Status = 'input' | 'active' | 'done'

type S = {
  shown: boolean
  picks: number[]
  answered: boolean
  sent: boolean
  status: Status
  leaving: boolean
}

const initial: S = { shown: false, picks: [0, 2], answered: false, sent: false, status: 'input', leaving: false }
const poster: S = { shown: true, picks: [0, 1, 2], answered: true, sent: true, status: 'done', leaving: false }

const STATUS_LABEL: Record<Status, string> = { input: 'Needs you', active: 'Working', done: 'Done' }
const STATUS_COLOR: Record<Status, AccentName> = { input: 'orange', active: 'yellow', done: 'green' }

const base = parseSnippet({
  title: 'Free up disk space',
  blocks: [
    {
      type: 'checklist',
      title: 'Folders to delete',
      items: [
        { label: 'Xcode DerivedData', detail: '~/Library/Developer/Xcode/DerivedData', meta: '12.4 GB' },
        { label: 'Old iOS simulators', detail: '6 unavailable runtimes', meta: '6.1 GB' },
        { label: 'npm cache', detail: '~/.npm/_cacache', meta: '2.9 GB' },
      ],
    },
  ],
  actions: [{ label: 'Clean up', style: 'danger' }, { label: 'Not now' }],
})
const SNIPPET: Snippet = base.ok ? base.value : { blocks: [], actions: [] }

const REST = { at: 'rest', x: 0.5, y: 0.5 }

/** The earlier activity rows' widths: placeholder, so the opening frame has a thread above the question. */
const EARLIER = [148, 212, 176, 120, 236, 164, 196]

async function script(a: Act<S>) {
  await a.wait(300)

  // 1. The agent's question lands, drawn as UI
  a.mark('ask')
  await a.set({ shown: true })
  await a.wait(1400)

  // 2. You tick the folder it left out
  a.mark('tick')
  await a.click('row')
  await a.set({ picks: [0, 1, 2] })
  await a.wait(500)

  // 3. Clean up: the snippet keeps what was sent, your answer goes to the agent
  a.mark('send')
  await a.click('send')
  await a.set({ answered: true })
  await a.move(REST)
  await a.set({ sent: true, status: 'active' })
  await a.wait(1300)

  // 4. The agent carries on and finishes
  a.mark('done')
  await a.set({ status: 'done' })
  await a.wait(2400)

  // The exchange leaves together, then resets unseen
  a.mark('exit')
  await a.set({ leaving: true })
  await a.wait(500)
  await a.snap({ ...initial })
}

/** The app's resolved theme (html data-theme), so the stage matches the window around it. */
function useAppTheme(): 'light' | 'dark' {
  return useSyncExternalStore(
    (change) => {
      const observer = new MutationObserver(change)
      observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
      return () => observer.disconnect()
    },
    () => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'),
  )
}

/** A short loop of an agent asking with a snippet and you answering it. Inert: it only shows. */
export function SnippetDemo() {
  const theme = useAppTheme()
  return (
    <div className="snippet-demo" inert>
      <Stage<S> width={640} height={460} theme={theme} initial={initial} poster={poster} script={script} cursor={{ at: REST }}>
        {(s) => <Scene s={s} />}
      </Stage>
    </div>
  )
}

function Scene({ s }: { s: S }) {
  const ref = useRef<HTMLDivElement>(null)
  // The cursor aims at the real snippet's parts: name the row it ticks and the button it presses.
  useLayoutEffect(() => {
    ref.current?.querySelector('[data-item="0.1"]')?.setAttribute('data-target', 'row')
    ref.current?.querySelector('[data-action="0"]')?.setAttribute('data-target', 'send')
  })

  const snippet: Snippet = s.answered ? { ...SNIPPET, answer: { action: 0, picks: { 0: s.picks }, at: '' } } : SNIPPET
  const lead = (
    <div className="snippet-demo__crumbs">
      <span className="snippet-demo__muted">Tanomu</span>
      <ChevronRight size={12} className="snippet-demo__sep" />
      <span className="snippet-demo__key">SCP-12</span>
      <span>Free up disk space</span>
    </div>
  )

  return (
    <Window lead={lead} className="snippet-demo__win" body={{ className: 'snippet-demo__body' }}>
      <span className="snippet-demo__status" data-status={s.status}>
        <StatusIcon category={s.status} color={STATUS_COLOR[s.status]} />
        <Roll>{STATUS_LABEL[s.status]}</Roll>
      </span>
      <div className="snippet-demo__thread" ref={ref} data-leaving={s.leaving || undefined}>
        {/* Earlier work, as placeholder: the story starts at the question. */}
        <div className="snippet-demo__activity">
          {EARLIER.map((w, i) => (
            <span key={i} className="snippet-demo__line">
              <span className="snippet-demo__dot" />
              <Bar w={w} h={6} tone={3} />
            </span>
          ))}
        </div>

        <article className="snippet-demo__entry">
          <Avatar name="Tanomu" kind="agent" />
          <div className="snippet-demo__content">
            <span className="snippet-demo__byline">
              Tanomu <span className="snippet-demo__muted">just now</span>
            </span>
            <p className="snippet-demo__text">Found about 21 GB that is safe to delete. Tick what should go:</p>
            <Collapse open={s.shown} reveal="drop">
              <SnippetView snippet={snippet} draftKey="snippet-demo" picks={{ 0: s.picks }} onAnswer={() => undefined} className="snippet-demo__snippet" />
            </Collapse>
          </div>
        </article>

        <Collapse open={s.sent} reveal="drop">
          <article className="snippet-demo__entry snippet-demo__entry--you">
            <Avatar name="You" />
            <div className="snippet-demo__content">
              <span className="snippet-demo__byline">You</span>
              <p className="snippet-demo__text">
                <strong>Clean up</strong> · 3 of 3 folders
              </p>
            </div>
          </article>
        </Collapse>

        <Collapse open={s.sent} reveal="drop">
          <article className="snippet-demo__entry">
            <Avatar name="Tanomu" kind="agent" live={s.status === 'active'} />
            <div className="snippet-demo__content">
              <span className="snippet-demo__byline">Tanomu</span>
              <p className="snippet-demo__text snippet-demo__reply">
                {s.status === 'active' && <Spinner size={12} />}
                <Roll>{s.status === 'done' ? 'Deleted 3 folders. That freed 21.4 GB.' : 'Deleting 3 folders'}</Roll>
              </p>
            </div>
          </article>
        </Collapse>
      </div>
      <span className="snippet-demo__rest" data-target="rest" />
    </Window>
  )
}

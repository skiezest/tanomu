import { useRef, useState } from 'react'
import { motion } from 'motion/react'
import { Check, Paperclip, Play, Plus } from '@/ds/icons'
import type { AccentName, Priority, StatusCategory } from '@shared/types'
import { ACCENTS } from '@shared/types'
import {
  Avatar,
  Badge,
  Button,
  IconButton,
  Input,
  Kbd,
  Menu,
  Morph,
  PriorityIcon,
  Segmented,
  SendButton,
  Shortcut,
  Spinner,
  StatusIcon,
  Switch,
  Tooltip,
  accent,
  ease,
  priorityLabels,
  spring,
  toast,
} from '@/ds'
import { parseSnippet, snippetAnswerText, type Snippet } from '@shared/snippets'
import { SnippetDemo, SnippetView } from '@/features/snippets'
import { Page } from './SettingsView'
import './DesignSystem.css'

const surfaces = ['--bg-app', '--bg-island', '--bg-raised', '--bg-hover', '--bg-active', '--bg-inverse']
const texts = ['--fg-primary', '--fg-secondary', '--fg-tertiary', '--fg-quaternary', '--fg-link']
const accents: readonly AccentName[] = ACCENTS
const typeScale = [
  ['--text-title-1', 'Delegate the work'],
  ['--text-title-2', 'Onboarding screen'],
  ['--text-title-3', 'Agent activity'],
  ['--text-large', 'Mind map note body'],
  ['--text-regular', 'Task description text'],
  ['--text-small', 'Interface default, 13px'],
  ['--text-mini', 'Metadata and hints'],
  ['--text-micro', 'KEY-12 · badges'],
]
const spaces = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
const radii = ['--radius-xs', '--radius-sm', '--radius-md', '--radius-lg', '--radius-xl']
const categories: StatusCategory[] = ['backlog', 'active', 'input', 'review', 'done', 'canceled']
const categoryColors: Record<StatusCategory, AccentName> = {
  backlog: 'gray',
  todo: 'gray',
  active: 'yellow',
  input: 'orange',
  review: 'mono',
  done: 'green',
  canceled: 'gray',
}

/**
 * A living catalog of the design system: every token and component rendered
 * with the real implementation, in the current theme.
 */
export function DesignSystem() {
  return (
    <Page title="Design system" lede="Tokens first, then components. Everything here is the real implementation, in the current theme." wide>
      <Section title="Surfaces" note="Quiet greys do the structure">
        <Swatches tokens={surfaces} />
      </Section>
      <Section title="Text">
        <Swatches tokens={texts} />
      </Section>
      <Section title="Accents" note="Color is for meaning: status, labels, the project mark">
        <div className="ds-gallery__grid">
          {accents.map((name) => (
            <div key={name} className="ds-gallery__swatch">
              <div className="ds-gallery__chip" style={{ background: accent(name) }} />
              <span className="ds-gallery__token">--accent-{name}</span>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Type" note="Inter 4.1 variable, optical sizing, 13px base">
        {typeScale.map(([token, sample]) => (
          <div key={token} className="ds-gallery__type">
            <span className="ds-gallery__type-meta">{token.replace('--text-', '')}</span>
            <span style={{ fontSize: `var(${token})`, fontWeight: token.includes('title') ? 590 : 450, letterSpacing: token.includes('title') ? 'var(--tracking-title)' : undefined }}>{sample}</span>
          </div>
        ))}
      </Section>

      <Section title="Space and radius" note="4px grid">
        <div className="ds-gallery__panel" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 2 }}>
          {spaces.map((step) => (
            <div key={step} className="ds-gallery__space">
              <span className="ds-gallery__type-meta">--space-{step}</span>
              <span className="ds-gallery__space-bar" style={{ width: `calc(var(--space-${step}) * 4)` }} />
            </div>
          ))}
        </div>
        <div className="ds-gallery__panel">
          {radii.map((token) => (
            <div key={token} className="ds-gallery__swatch" style={{ alignItems: 'center' }}>
              <div className="ds-gallery__radius" style={{ borderRadius: `var(${token})` }} />
              <span className="ds-gallery__token">{token.replace('--radius-', '')}</span>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Motion" note="Fast in, long soft settle">
        <MotionDemo />
      </Section>

      <Section title="Buttons">
        <div className="ds-gallery__panel">
          <Button variant="primary" shortcut="⌘↵" icon={<Play />}>
            Start agent
          </Button>
          <Button variant="secondary" icon={<Plus />}>
            New task
          </Button>
          <Button>Ghost</Button>
          <Button variant="danger">Stop</Button>
          <Button variant="primary" size="sm">
            Small
          </Button>
          <Tooltip label="Attach files" shortcut="mod+u">
            <IconButton label="Attach" icon={<Paperclip />} />
          </Tooltip>
          <Button variant="secondary" disabled>
            Disabled
          </Button>
        </div>
      </Section>

      <Section title="Send" note="Fills once there is something to send; on send the arrow leaves through the top">
        <SendDemo />
      </Section>

      <Section title="Status and priority" note="The circle fills as work moves along">
        <div className="ds-gallery__panel">
          {categories.map((category) => (
            <Badge key={category} variant="plain" icon={<StatusIcon category={category} color={categoryColors[category]} />}>
              {category}
            </Badge>
          ))}
        </div>
        <div className="ds-gallery__panel">
          {([0, 1, 2, 3, 4] as Priority[]).map((p) => (
            <Badge key={p} variant="plain" icon={<PriorityIcon priority={p} />}>
              {priorityLabels[p]}
            </Badge>
          ))}
        </div>
      </Section>

      <Section title="Badges, avatars, keys">
        <div className="ds-gallery__panel">
          <Badge color="mono">Feature</Badge>
          <Badge color="red">Bug</Badge>
          <Badge color="mono" size="sm">
            iOS
          </Badge>
          <Badge variant="solid" color="green" icon={<Check />}>
            Connected
          </Badge>
          <Avatar name="Alex" />
          <Avatar name="Tanomu" kind="agent" />
          <Avatar name="Tanomu" kind="agent" live />
          <Avatar name="UI subagent" kind="subagent" />
          <Kbd>⌘</Kbd>
          <Shortcut binding="mod+k" />
          <Shortcut binding="g b" />
        </div>
      </Section>

      <Section title="Inputs and controls">
        <Controls />
      </Section>

      <Section title="Snippets" note="UI an agent sends in its thread: data only, drawn with these parts">
        <div className="ds-gallery__snippets">
          <SnippetDemo />
          <SnippetView snippet={SPECIMEN_SHOW} draftKey="ds-specimen-show" />
          <SnippetView
            snippet={SPECIMEN_ASK}
            draftKey="ds-specimen-ask"
            onAnswer={(action, picks) => toast({ title: 'Would send to the agent', body: snippetAnswerText(SPECIMEN_ASK, { action, picks }) })}
          />
        </div>
      </Section>
    </Page>
  )
}

const specimen = (input: unknown): Snippet => {
  const parsed = parseSnippet(input)
  return parsed.ok ? parsed.value : { blocks: [{ type: 'callout', tone: 'danger', markdown: parsed.problem }], actions: [] }
}

/** Every block that only shows. */
const SPECIMEN_SHOW = specimen({
  title: 'Snapshot tests',
  blocks: [
    { type: 'stats', items: [{ label: 'Passed', value: 40 }, { label: 'Failed', value: 2, detail: 'both on iPad' }, { label: 'Time', value: '3m 12s' }] },
    { type: 'callout', tone: 'success', markdown: 'Every iPhone size matches the reference images.' },
    { type: 'table', title: 'Failures', columns: ['Test', 'Device', 'Diff'], rows: [['OnboardingView', 'iPad Pro 13″', '2.4%'], ['PaywallView', 'iPad mini', '0.8%']] },
    { type: 'bars', title: 'Slowest suites', unit: 's', items: [{ label: 'Onboarding', value: 74 }, { label: 'Paywall', value: 52 }, { label: 'Settings', value: 31 }] },
    { type: 'text', markdown: 'Text goes through the app\'s **Markdown**, without images or HTML.' },
  ],
})

/** The blocks that ask: options to pick, then a button. */
const SPECIMEN_ASK = specimen({
  title: 'Which fixes should I apply?',
  blocks: [
    {
      type: 'options',
      multiple: true,
      items: [
        { label: 'Raise the iPad tolerance', description: 'Accept diffs under 3% on iPad only.', selected: true },
        { label: 'Re-record the references', description: 'Take today\'s renders as the new baseline.' },
      ],
    },
    { type: 'callout', tone: 'warning', markdown: 'Re-recording hides any real regression in these two views.' },
  ],
  actions: [{ label: 'Apply', style: 'primary' }, { label: 'Skip' }],
})

function Section({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="ds-gallery__section">
      <h2 className="ds-gallery__heading">
        {title}
        {note && <span>{note}</span>}
      </h2>
      {children}
    </section>
  )
}

function Swatches({ tokens }: { tokens: string[] }) {
  return (
    <div className="ds-gallery__grid">
      {tokens.map((token) => (
        <div key={token} className="ds-gallery__swatch">
          <div className="ds-gallery__chip" style={{ background: token.startsWith('--fg') ? 'var(--bg-island)' : `var(${token})` }}>
            {token.startsWith('--fg') && <span style={{ display: 'block', padding: '14px 12px', color: `var(${token})`, fontWeight: 510 }}>Aa</span>}
          </div>
          <span className="ds-gallery__token">{token}</span>
        </div>
      ))}
    </div>
  )
}

/** The send button's states side by side, and one to press. */
function SendDemo() {
  const [sent, setSent] = useState(0)
  const [working, setWorking] = useState(false)
  const nothing = () => {}
  return (
    <div className="ds-gallery__panel">
      <SendButton ready={false} onSend={nothing} label="Empty" />
      <SendButton ready onSend={nothing} label="Ready" />
      <SendButton ready={false} working onSend={nothing} onStop={nothing} />
      <SendButton ready sent={sent} shortcut="enter" working={working} onSend={() => setSent((n) => n + 1)} onStop={() => setWorking(false)} />
      <Switch checked={working} onChange={setWorking} label="Working" />
      <span className="ds-gallery__type-meta">Working</span>
    </div>
  )
}

function MotionDemo() {
  const [on, setOn] = useState(false)
  return (
    <div className="ds-gallery__panel" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
      {[
        ['ease-out', { duration: 0.5, ease: ease.out }],
        ['spring.layout', spring.layout],
        ['spring.pop', spring.pop],
      ].map(([name, transition]) => (
        <div key={name as string} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <span className="ds-gallery__type-meta">{name as string}</span>
          <div className="ds-gallery__motion-track">
            <motion.span className="ds-gallery__motion-dot" animate={{ left: on ? 'calc(100% - 24px)' : '4px' }} transition={transition as object} />
          </div>
        </div>
      ))}
      <div>
        <Button variant="secondary" onClick={() => setOn(!on)}>
          Play
        </Button>
      </div>
    </div>
  )
}

const activities = ['Reading the task', 'Editing ContentView.swift', 'Building for iPhone 17', 'Ran 42 snapshot tests']

function Controls() {
  const [mode, setMode] = useState<'board' | 'list'>('board')
  const [on, setOn] = useState(true)
  const [step, setStep] = useState(0)
  const [menuOpen, setMenuOpen] = useState(false)
  const [priority, setPriority] = useState<string>('2')
  const anchor = useRef<HTMLButtonElement>(null)

  return (
    <>
      <div className="ds-gallery__panel">
        <div style={{ width: 240 }}>
          <Input placeholder="Search tasks…" />
        </div>
        <Segmented id="ds-demo" value={mode} onChange={setMode} options={[{ value: 'board', label: 'Board' }, { value: 'list', label: 'List' }]} />
        <Switch label="Demo switch" checked={on} onChange={setOn} />
        <Spinner />
        <Button ref={anchor} variant="secondary" icon={<PriorityIcon priority={Number(priority) as Priority} />} onClick={() => setMenuOpen(true)}>
          {priorityLabels[Number(priority) as Priority]}
        </Button>
        <Menu
          open={menuOpen}
          onClose={() => setMenuOpen(false)}
          anchor={anchor}
          selected={priority}
          onSelect={setPriority}
          items={([0, 1, 2, 3, 4] as Priority[]).map((p) => ({ value: String(p), label: priorityLabels[p], icon: <PriorityIcon priority={p} />, key: String(p) }))}
        />
        <Button onClick={() => toast({ title: 'SCP-4 is ready for review', body: 'The agent finished and attached a screenshot.' })}>Show toast</Button>
      </div>
      <div className="ds-gallery__panel">
        <Morph className="ds-gallery__morph">{activities[step % activities.length]}</Morph>
        <Button variant="secondary" onClick={() => setStep(step + 1)}>
          Morph text
        </Button>
      </div>
    </>
  )
}

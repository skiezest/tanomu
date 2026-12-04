import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import {
  CLAUDE_AI_DIRECTORY,
  CONNECTOR_GROUPS,
  availableConnectors,
  entrySummary,
  claudeAiMatch,
  connectedEntries,
  connectorSpec,
  projectsLine,
  toggleProject,
  type ClaudeAiStatus,
  type ConnectedEntry,
  type ConnectorProjects,
  type ConnectorSpec,
  type ConnectorsStatus,
} from '@shared/connectors'
import { CLAUDE_CONNECTORS_URL } from '@shared/fixes'
import { Button, Field, IconButton, Input, Menu, Morph, ProjectMark, Segmented, Spinner, Switch, TextArea, ease, type MenuItem } from '@/ds'
import { ArrowUpRight, Blocks, ChevronsUpDown, MoreHorizontal, Plus, RotateCw, Trash2, UserRound } from '@/ds/icons'
import { Group, Row } from '@/features/settings/SettingsView'
import { CommandKeys } from '@/features/settings/CommandKeys'
import { useScop } from '@/state/store'
import { ConnectorMark } from './ConnectorMark'
import { customKind } from './brand'
import {
  ADD_SERVER_ANCHOR,
  addConnector,
  cancelSignIn,
  checkConnector,
  connectorRowId,
  refreshClaudeAi,
  refreshConnectors,
  setClaudeAiProjects,
  setConnectorProjects,
  settleArrival,
  signInConnector,
  turnOffConnector,
  turnOnConnector,
  useConnectors,
} from './connectors'
import './ConnectorGroups.css'

/** How often the page asks again while Claude Code is listing the claude.ai connectors. */
const CHECKING_POLL_MS = 1500

const openPage = (url: string) => window.open(url, '_blank')

/** Asks main for the connectors once, then again while Claude Code is still listing the claude.ai ones. */
export function useConnectorsStatus(): ConnectorsStatus | undefined {
  const status = useConnectors((s) => s.status)
  useEffect(() => void refreshConnectors().catch(() => undefined), [])
  const checking = status?.claudeAi.checking
  useEffect(() => {
    if (!checking) return
    const timer = setInterval(() => void refreshConnectors().catch(() => undefined), CHECKING_POLL_MS)
    return () => clearInterval(timer)
  }, [checking])
  return status
}

/**
 * Settings › Integrations: what's connected first (from any source, each with the projects that use it), then what
 * can be added, by kind of work, then the claude.ai directory and the user's own servers.
 */
export function ConnectorGroups() {
  const status = useConnectorsStatus()
  if (!status) {
    return (
      <Group title="Connected">
        <Row icon={<span className="connector-mark connector-mark--md connector-mark--loading" aria-hidden />} label="Loading connectors…">
          <Spinner />
        </Row>
      </Group>
    )
  }
  const entries = connectedEntries(status)
  const available = availableConnectors(status)
  return (
    <>
      <Group
        title={entries.length ? `Connected · ${entries.length}` : 'Connected'}
        footer={entries.length ? 'A connector loads only in the projects picked for it, so the others don’t carry its tools.' : undefined}
      >
        {entries.map((entry) => (
          <ConnectedRow key={entry.key} entry={entry} status={status} />
        ))}
        {!entries.length && (
          <Row
            icon={<span className="connector-mark connector-mark--md"><Blocks aria-hidden /></span>}
            label="Nothing connected yet"
            hint={status.claudeAi.checking ? 'Asking Claude Code which connectors your claude.ai account has…' : 'Sign in to one below, and it shows up here with the projects that use it.'}
          >
            {status.claudeAi.checking && <Spinner />}
          </Row>
        )}
      </Group>
      {CONNECTOR_GROUPS.map((group) => {
        const specs = available.filter((spec) => spec.group === group.id)
        if (!specs.length) return null
        return (
          <Group key={group.id} title={group.title}>
            {specs.map((spec) => (
              <AvailableRow key={spec.id} spec={spec} viaClaudeAi={claudeAiMatch(spec, status.claudeAi.connectors)} />
            ))}
          </Group>
        )
      })}
      <Group title="More from claude.ai">
        <ClaudeAiDirectoryRow claudeAi={status.claudeAi} />
      </Group>
      <Group title="Your own MCP servers">
        <AddServer />
      </Group>
    </>
  )
}

/* ───────── Which projects get it ───────── */

/** "All projects", "Tanomu", "No projects": which projects' runs load a connector. A menu to pick them. */
function ProjectsPicker({ name, projects, onChange }: { name: string; projects: ConnectorProjects; onChange: (projects: ConnectorProjects) => Promise<unknown> }) {
  const all = useScop((s) => s.projects)
  const anchor = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const ids = useMemo(() => all.map((p) => p.id), [all])
  const names = useMemo(() => Object.fromEntries(all.map((p) => [p.id, p.name])), [all])
  const items: MenuItem[] = [
    { value: 'all', label: 'All projects', description: 'Every task, now and in new projects' },
    ...all.map((p, index) => ({ value: p.id, label: p.name, icon: <ProjectMark color={p.color} name={p.name} image={p.image} size="sm" />, divider: index === 0 })),
  ]
  const selected = projects === 'all' ? ['all', ...ids] : projects
  const line = projectsLine(projects, names)
  return (
    <>
      <button
        ref={anchor}
        type="button"
        className="ds-select connector__projects"
        data-off={line === 'No projects' || undefined}
        aria-label={`Projects that use ${name}: ${line}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <span className="ds-select__value">{line}</span>
        <ChevronsUpDown className="ds-select__chevron" />
      </button>
      <Menu
        open={open}
        onClose={() => setOpen(false)}
        anchor={anchor}
        placement="bottom-end"
        items={items}
        selected={selected}
        multiple
        searchable={all.length > 6}
        placeholder="Filter projects…"
        onSelect={(value) => void onChange(toggleProject(projects, value, ids))}
      />
    </>
  )
}

/* ───────── Shared pieces ───────── */

/** Runs one bridge call at a time for a row, keeping what went wrong. */
function useAction() {
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string>()
  const run = async (action: () => Promise<unknown>): Promise<boolean> => {
    setBusy(true)
    setProblem(undefined)
    try {
      await action()
      return true
    } catch (error) {
      setProblem(error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(error))
      return false
    } finally {
      setBusy(false)
    }
  }
  return { busy, problem, run, clear: () => setProblem(undefined) }
}

/** Opens a form under its row; with reduced motion it just appears. */
function Reveal({ open, children }: { open: boolean; children: ReactNode }) {
  const still = useReducedMotion()
  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.div
          className="connector__form-wrap"
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: 'auto', opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          // --duration-fast
          transition={{ duration: still ? 0 : 0.14, ease: ease.out }}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  )
}

function Help({ spec }: { spec?: ConnectorSpec }) {
  if (!spec?.help) return null
  return (
    <a className="connector__link" href={spec.help.url} target="_blank" rel="noreferrer">
      {spec.help.label}
    </a>
  )
}

/** A row's icon: the service's mark, or a custom server's command or URL glyph. */
function markFor(entry: Pick<ConnectedEntry, 'kind' | 'id'>, status?: ConnectorsStatus) {
  if (entry.kind === 'custom') {
    const custom = status?.custom.find((c) => c.id === entry.id)
    return <ConnectorMark id={custom?.name ?? entry.id} custom={customKind(custom?.target ?? '')} />
  }
  return <ConnectorMark id={entry.id} />
}

/* ───────── Connected ───────── */

function ConnectedRow({ entry, status }: { entry: ConnectedEntry; status: ConnectorsStatus }) {
  const { busy, problem, run } = useAction()
  const [menuOpen, setMenuOpen] = useState(false)
  const more = useRef<HTMLButtonElement>(null)
  const arrived = useConnectors((s) => s.arrived === entry.key)
  const still = useReducedMotion()
  const spec = entry.kind === 'catalog' ? connectorSpec(entry.id) : undefined
  const custom = entry.kind === 'custom' ? status.custom.find((c) => c.id === entry.id) : undefined
  const signsIn = !!spec?.signIn || !!status.states[entry.id]?.signedIn
  const signingIn = busy && entry.health === 'signed-out' && entry.kind !== 'claude-ai'

  // Just turned on: bring the row into view and hand focus to its projects, the next thing to pick.
  useEffect(() => {
    const row = arrived ? document.getElementById(connectorRowId(entry.key)) : null
    if (!row) return
    row.scrollIntoView({ block: 'nearest', behavior: still ? 'auto' : 'smooth' })
    row.querySelector<HTMLButtonElement>('.connector__projects')?.focus({ preventScroll: true })
    const timer = setTimeout(settleArrival, 1600) // --duration-flash
    return () => clearTimeout(timer)
  }, [arrived, still, entry.key])

  const setProjects = (projects: ConnectorProjects) => (entry.kind === 'claude-ai' ? setClaudeAiProjects(entry.id, projects) : setConnectorProjects(entry.id, projects))
  const check = () => void run(() => (entry.kind === 'claude-ai' ? refreshClaudeAi() : checkConnector(entry.id)))
  const signInAgain = () => (entry.kind === 'claude-ai' ? openPage(CLAUDE_CONNECTORS_URL) : void run(() => signInConnector(entry.id, {})))

  const label = (
    <>
      {entry.name}
      {entry.kind === 'claude-ai' && <span className="connector__source">claude.ai</span>}
    </>
  )

  const where = entry.kind === 'claude-ai' ? 'on claude.ai' : ''
  const hint = signingIn ? (
    'Finish on the page that opened in your browser, then come back.'
  ) : problem ? (
    <span className="connector__problem">{problem}</span>
  ) : entry.health === 'signed-out' ? (
    <span className="connector__problem">Signed out{where && ` ${where}`}.</span>
  ) : entry.health === 'failed' ? (
    <>
      <span className="connector__problem">{entry.problem ?? 'Claude Code couldn’t reach it the last time Tanomu looked.'}</span> <Help spec={spec} />
    </>
  ) : custom ? (
    <span className="connector__target mono">{entrySummary(entry, status)}</span>
  ) : (
    entrySummary(entry, status)
  )

  // The one button that fixes what's wrong; a healthy row shows how many tools it brings instead.
  const fix =
    entry.health === 'ok' ? undefined : entry.health === 'signed-out' ? (
      signingIn ? (
        <Button variant="ghost" onClick={() => void cancelSignIn(entry.id)}>
          Cancel
        </Button>
      ) : (
        <Button variant="secondary" icon={entry.kind === 'claude-ai' ? <ArrowUpRight /> : undefined} onClick={signInAgain}>
          {entry.kind === 'claude-ai' ? 'Sign in on claude.ai' : 'Sign in again'}
        </Button>
      )
    ) : (
      <Button variant="secondary" icon={<RotateCw />} disabled={busy} onClick={check}>
        {busy ? 'Checking…' : 'Try again'}
      </Button>
    )

  const items: MenuItem[] =
    entry.kind === 'claude-ai'
      ? [
          { value: 'check', label: 'Check claude.ai again', icon: <RotateCw /> },
          { value: 'manage', label: 'Manage on claude.ai', icon: <ArrowUpRight /> },
        ]
      : [
          { value: 'check', label: 'Check again', icon: <RotateCw /> },
          ...(signsIn ? [{ value: 'sign-in', label: 'Sign in again', icon: <UserRound /> }] : []),
          ...(spec?.help ? [{ value: 'help', label: spec.help.label, icon: <ArrowUpRight /> }] : []),
          { value: 'off', label: custom ? 'Remove' : signsIn ? 'Sign out' : 'Turn off', icon: <Trash2 />, divider: true },
        ]
  const act = (value: string) => {
    if (value === 'check') check()
    else if (value === 'manage') openPage(CLAUDE_CONNECTORS_URL)
    else if (value === 'sign-in') signInAgain()
    else if (value === 'help' && spec?.help) openPage(spec.help.url)
    else if (value === 'off') void run(() => turnOffConnector(entry.id))
  }

  return (
    <Row
      id={connectorRowId(entry.key)}
      className="connector__row"
      data-arrived={arrived || undefined}
      data-health={entry.health}
      icon={markFor(entry, status)}
      label={label}
      hint={hint}
    >
      {fix ?? (busy ? <Spinner /> : entry.tools !== undefined && <Morph className="connector__tools">{entry.tools === 1 ? '1 tool' : `${entry.tools} tools`}</Morph>)}
      <ProjectsPicker name={entry.name} projects={entry.projects} onChange={setProjects} />
      <IconButton ref={more} icon={<MoreHorizontal />} label={`More for ${entry.name}`} aria-haspopup="menu" aria-expanded={menuOpen} onClick={() => setMenuOpen(true)} />
      <Menu open={menuOpen} onClose={() => setMenuOpen(false)} anchor={more} placement="bottom-end" items={items} searchable={false} onSelect={act} />
    </Row>
  )
}

/* ───────── Add more ───────── */

function AvailableRow({ spec, viaClaudeAi }: { spec: ConnectorSpec; viaClaudeAi?: string }) {
  const [open, setOpen] = useState(false)
  const [values, setValues] = useState<Record<string, string>>({})
  const [region, setRegion] = useState(spec.signIn?.regions?.[0]?.id ?? '')
  const { busy, problem, run, clear } = useAction()
  const ready = spec.fields.every((field) => field.optional || values[field.key]?.trim())

  const connect = async () => {
    if (!(await run(() => turnOnConnector(spec.id, values)))) return
    setOpen(false)
    setValues({})
  }
  const signIn = async () => {
    if (await run(() => signInConnector(spec.id, { region: region || undefined }))) setOpen(false)
  }
  const cancel = () => {
    setOpen(false)
    clear()
  }

  // Only claude.ai reaches it, and the account doesn't have it yet.
  if (spec.claudeAi) {
    return (
      <Row icon={<ConnectorMark id={spec.id} />} label={spec.name} hint={`${spec.summary} ${spec.name} lets only approved apps sign in, so Tanomu uses the one you connect on claude.ai.`}>
        <Button variant="secondary" icon={<ArrowUpRight />} onClick={() => openPage(CLAUDE_AI_DIRECTORY)}>
          Connect on claude.ai
        </Button>
      </Row>
    )
  }

  const waiting = busy && !!spec.signIn
  const hint = waiting ? (
    'Finish on the page that opened in your browser, then come back.'
  ) : problem && !open ? (
    <>
      <span className="connector__problem">{problem}</span> {spec.needs && `Needs ${spec.needs}`} <Help spec={spec} />
    </>
  ) : viaClaudeAi ? (
    <>
      {spec.summary} <span className="connector__aside">Claude Code tasks already have it through claude.ai; sign in here for Codex too.</span>
    </>
  ) : (
    spec.summary
  )

  let action: ReactNode
  if (waiting) {
    action = (
      <>
        <Spinner />
        <Button variant="ghost" onClick={() => void cancelSignIn(spec.id)}>
          Cancel
        </Button>
      </>
    )
  } else if (open) {
    action = null
  } else if (spec.signIn) {
    action = (
      <Button
        variant="secondary"
        onClick={() => {
          clear()
          if (spec.signIn?.regions) setOpen(true)
          else void signIn()
        }}
      >
        {problem ? 'Try again' : 'Sign in'}
      </Button>
    )
  } else if (spec.fields.length) {
    action = (
      <Button
        variant="secondary"
        onClick={() => {
          clear()
          setOpen(true)
        }}
      >
        Connect
      </Button>
    )
  } else {
    action = (
      <Button variant="secondary" disabled={busy} onClick={() => void connect()}>
        {busy ? 'Starting…' : problem ? 'Try again' : 'Turn on'}
      </Button>
    )
  }

  return (
    <>
      <Row id={connectorRowId(spec.id)} icon={<ConnectorMark id={spec.id} />} label={spec.name} hint={hint}>
        {action}
      </Row>
      <Reveal open={open}>
        {spec.signIn?.regions ? (
          <form
            className="connector__form"
            onSubmit={(event) => {
              event.preventDefault()
              if (!busy) void signIn()
            }}
          >
            <div className="connector__actions">
              <span className="connector__actions-note">{problem ? <span className="connector__problem">{problem}</span> : `Where your ${spec.name} data lives.`}</span>
              <Segmented id={`region-${spec.id}`} label={`${spec.name} region`} value={region} onChange={setRegion} options={spec.signIn.regions.map((entry) => ({ value: entry.id, label: entry.label }))} />
              <Button variant="secondary" disabled={busy} onClick={cancel}>
                Cancel
              </Button>
              <Button variant="primary" type="submit" disabled={busy}>
                {busy ? 'Waiting…' : 'Sign in'}
              </Button>
            </div>
          </form>
        ) : (
          <form
            className="connector__form"
            onSubmit={(event) => {
              event.preventDefault()
              if (ready && !busy) void connect()
            }}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && !busy) {
                event.stopPropagation()
                cancel()
              }
            }}
          >
            <div className="connector__fields">
              {spec.fields.map((field, index) => (
                <Field key={field.key} label={field.optional ? `${field.label} (optional)` : field.label}>
                  <Input
                    autoFocus={index === 0}
                    type={field.secret ? 'password' : 'text'}
                    className="mono"
                    value={values[field.key] ?? ''}
                    placeholder={field.placeholder}
                    disabled={busy}
                    onChange={(event) => setValues((current) => ({ ...current, [field.key]: event.target.value }))}
                  />
                </Field>
              ))}
            </div>
            <div className="connector__actions">
              <span className="connector__actions-note">
                {problem ? <span className="connector__problem">{problem}</span> : spec.needs ? `Needs ${spec.needs}` : 'Kept on this Mac, in the keychain.'} <Help spec={spec} />
              </span>
              <Button variant="secondary" disabled={busy} onClick={cancel}>
                Cancel
              </Button>
              <Button variant="primary" type="submit" disabled={busy || !ready}>
                {busy ? 'Starting…' : 'Connect'}
              </Button>
            </div>
          </form>
        )}
      </Reveal>
    </>
  )
}

/* ───────── claude.ai's directory ───────── */

function ClaudeAiDirectoryRow({ claudeAi }: { claudeAi: ClaudeAiStatus }) {
  // "No claude.ai connectors yet" is where an account starts, not a failure.
  const failed = !!claudeAi.problem && !/^No claude\.ai connectors yet/.test(claudeAi.problem)
  return (
    <Row
      icon={<ConnectorMark id="claude" />}
      label="Anthropic’s connector directory"
      hint={
        failed ? (
          <span className="connector__problem">{claudeAi.problem}</span>
        ) : claudeAi.checking ? (
          'Asking Claude Code which connectors your claude.ai account has…'
        ) : (
          'Google Drive, Asana, Canva, HubSpot and more. Connect one on claude.ai and it shows up above, already signed in.'
        )
      }
    >
      {claudeAi.checking ? (
        <Spinner />
      ) : failed ? (
        <Button variant="secondary" icon={<RotateCw />} onClick={() => void refreshClaudeAi()}>
          Check again
        </Button>
      ) : (
        <IconButton icon={<RotateCw />} label="Check claude.ai again" onClick={() => void refreshClaudeAi()} />
      )}
      <Button variant="secondary" icon={<ArrowUpRight />} onClick={() => openPage(CLAUDE_AI_DIRECTORY)}>
        Browse on claude.ai
      </Button>
    </Row>
  )
}

/* ───────── The user's own servers ───────── */

const BLANK = { name: '', target: '', secrets: '', delegate: false }

function AddServer() {
  const open = useConnectors((s) => s.adding)
  const setOpen = (adding: boolean) => useConnectors.setState({ adding })
  const [input, setInput] = useState(BLANK)
  const { busy, problem, run, clear } = useAction()
  const isUrl = /^https?:\/\//i.test(input.target.trim())
  const ready = input.name.trim() && input.target.trim()

  // Opened from elsewhere (⌥⌘C) and left: the form starts closed next time.
  useEffect(() => () => useConnectors.setState({ adding: false }), [])

  const close = () => {
    setOpen(false)
    setInput(BLANK)
    clear()
  }
  const add = async () => {
    if (await run(() => addConnector(input))) close()
  }

  return (
    <>
      <Row
        id={ADD_SERVER_ANCHOR}
        icon={
          <span className="connector-mark connector-mark--md">
            <Plus aria-hidden />
          </span>
        }
        label="Add a server"
        hint={
          <>
            Anything that speaks MCP: a command that starts it on this Mac, or a URL. A URL that asks for a sign-in opens its sign-in page.
            <CommandKeys id="connectors.add" />
          </>
        }
      >
        {!open && (
          <Button variant="secondary" onClick={() => setOpen(true)}>
            Add server
          </Button>
        )}
      </Row>
      <Reveal open={open}>
        <form
          className="connector__form"
          onSubmit={(event) => {
            event.preventDefault()
            if (ready && !busy) void add()
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && !busy) {
              event.stopPropagation()
              close()
            }
          }}
        >
          <div className="connector__fields">
            <Field label="Name">
              <Input autoFocus value={input.name} placeholder="Jira" disabled={busy} onChange={(event) => setInput({ ...input, name: event.target.value })} />
            </Field>
            <Field label="Command or URL">
              <Input className="mono" value={input.target} placeholder="npx -y some-mcp-server" disabled={busy} onChange={(event) => setInput({ ...input, target: event.target.value })} />
            </Field>
          </div>
          <Field label={isUrl ? 'Headers, one per line, if it has no sign-in' : 'Environment, one per line'}>
            <TextArea
              className="mono connector__secrets"
              value={input.secrets}
              placeholder={isUrl ? 'Leave empty to sign in' : 'API_TOKEN=…'}
              disabled={busy}
              spellCheck={false}
              onChange={(event) => setInput({ ...input, secrets: event.target.value })}
            />
          </Field>
          <div className="connector__actions">
            <span className="connector__actions-note">
              {problem ? (
                <span className="connector__problem">{problem}</span>
              ) : (
                <span className="connector__delegate">
                  <Switch label="Also give it to the Delegate" checked={input.delegate} onChange={(delegate) => setInput({ ...input, delegate })} />
                  Also give it to the Delegate, which uses it without asking
                </span>
              )}
            </span>
            <Button variant="secondary" disabled={busy} onClick={close}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" disabled={busy || !ready}>
              {busy ? (isUrl && !input.secrets.trim() ? 'Waiting for sign-in…' : 'Starting…') : 'Add'}
            </Button>
          </div>
        </form>
      </Reveal>
    </>
  )
}

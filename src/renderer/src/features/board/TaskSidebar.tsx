import { useEffect, useState, type ReactNode } from 'react'
import { BookMarked, Folder, GitBranch, Play, RotateCcw, Smartphone, Tag, UserRound, X } from '@/ds/icons'
import type { Priority, Project, Task } from '@shared/types'
import { hasSeveralAccounts, resolveAccount, runsOnAccount, type AccountSource } from '@shared/accounts'
import { useAccountUsage } from '@/features/limits/accountUsage'
import { TASK_ACCOUNT_BINDING } from '@/features/accounts'
import type { SimulatorDevice } from '@shared/bridge'
import { Avatar, Badge, Button, IconButton, Morph, PriorityIcon, StatusIcon, Tooltip, formatShortcut, priorityLabels, toast } from '@/ds'
import { bridge } from '@/bridge'
import { useScop } from '@/state/store'
import { quietAgentAction } from './startButton'
import { canStop } from '@shared/agent-stop'
import { createWorktree, isResumable, moveToColumn, removeWorktree, startOrResume } from './agentActions'
import { PropertyPill } from './PropertyPill'
import { useWaiting } from './blockers'
import { TaskLinkButton, useTaskLinks } from './TaskLinks'
import { isAgentBusy, labelItems, mapItems, priorityItems, statusById, statusItems, toggleId } from './taskMeta'
import { formatCost, formatDuration, fullDate, timeAgo, useNow } from './time'
import './TaskSidebar.css'

export type SidebarField = 'status' | 'priority' | 'labels' | 'account'

interface TaskSidebarProps {
  task: Task
  project: Project
  /** A picker opened from the keyboard. */
  openField?: SidebarField
  onOpenFieldChange: (field: SidebarField | undefined) => void
}

export function TaskSidebar({ task, project, openField, onOpenFieldChange }: TaskSidebarProps) {
  const { updateTask } = useScop.getState()
  const update = (patch: Partial<Task>) => updateTask(task.id, patch)
  const status = statusById(project, task.statusId)
  const labels = project.labels.filter((l) => task.labelIds.includes(l.id))
  const maps = project.maps.filter((m) => task.mapIds.includes(m.id))
  const fieldProps = (field: SidebarField) => ({
    open: openField === field,
    onOpenChange: (open: boolean) => onOpenFieldChange(open ? field : undefined),
  })

  return (
    <aside className="task-sidebar">
      <AgentBlock task={task} quiet={quietAgentAction(status?.category)} account={<AccountRow task={task} project={project} {...fieldProps('account')} />} />

      <Section title="Properties">
        <Row label="Status">
          <PropertyPill variant="row" label="Change status" shortcut="s" items={statusItems(project)} selected={task.statusId} placeholder="Change status…" onSelect={(id) => moveToColumn(task.id, id)} {...fieldProps('status')}>
            {status && <StatusIcon category={status.category} color={status.color} />}
            <span className="board-pill__text">{status?.name ?? 'No status'}</span>
          </PropertyPill>
        </Row>
        <Row label="Priority">
          <PropertyPill variant="row" label="Set priority" shortcut="p" items={priorityItems} selected={String(task.priority)} placeholder="Set priority…" onSelect={(value) => update({ priority: Number(value) as Priority })} {...fieldProps('priority')}>
            <PriorityIcon priority={task.priority} />
            <span className={task.priority === 0 ? 'board-pill__muted' : undefined}>{priorityLabels[task.priority]}</span>
          </PropertyPill>
        </Row>
        <Row label="Labels">
          <PropertyPill variant="row" label="Change labels" shortcut="l" multiple items={labelItems(project)} selected={task.labelIds} placeholder="Add labels…" onSelect={(id) => update({ labelIds: toggleId(task.labelIds, id) })} {...fieldProps('labels')}>
            {labels.length ? (
              labels.map((label) => (
                <Badge key={label.id} color={label.color} size="sm">
                  {label.name}
                </Badge>
              ))
            ) : (
              <>
                <Tag size={14} className="board-pill__muted" />
                <span className="board-pill__muted">Add label</span>
              </>
            )}
          </PropertyPill>
        </Row>
      </Section>

      <Relations task={task} />

      <Section title="Context">
        <Row label="Maps">
          <PropertyPill variant="row" label="Link context maps" multiple items={mapItems(project)} selected={task.mapIds} placeholder="Link maps…" onSelect={(id) => update({ mapIds: toggleId(task.mapIds, id) })}>
            {maps.length ? (
              maps.map((map) => (
                <span key={map.id} className="task-sidebar__chip" title={map.name}>
                  <BookMarked size={12} />
                  <span className="task-sidebar__chip-text">{map.name}</span>
                </span>
              ))
            ) : (
              <>
                <BookMarked size={14} className="board-pill__muted" />
                <span className="board-pill__muted">{project.maps.length ? 'Link maps' : 'No maps yet'}</span>
              </>
            )}
          </PropertyPill>
        </Row>
      </Section>

      <Section title="Workspace">
        <FolderRow task={task} project={project} />
        <WorktreeRow task={task} project={project} />
        <SimulatorRow task={task} />
      </Section>
    </aside>
  )
}

/* ───────── Relations ───────── */

/** The tasks this one waits on and the ones waiting on it; only when there are any. Each opens its task. */
function Relations({ task }: { task: Task }) {
  const { blockers, dependents } = useTaskLinks(task)
  if (!blockers.length && !dependents.length) return null
  return (
    <Section title="Relations">
      {blockers.length > 0 && (
        <Row label="Blocked by">
          {blockers.map((link) => (
            // ⇧B opens the first blocker still open, else the first.
            <TaskLinkButton key={link.id} link={link} blocker shortcut={link.id === (blockers.find((b) => !b.merged) ?? blockers[0]).id ? 'shift+b' : undefined} />
          ))}
        </Row>
      )}
      {dependents.length > 0 && (
        <Row label="Blocks">
          {dependents.map((link, i) => (
            // With nothing to wait on, ⇧B opens the first task waiting on this one.
            <TaskLinkButton key={link.id} link={link} shortcut={!blockers.length && i === 0 ? 'shift+b' : undefined} />
          ))}
        </Row>
      )}
    </Section>
  )
}

/* ───────── Agent ───────── */

const stateLabels: Record<Task['agent']['state'], string> = {
  idle: 'Not started',
  queued: 'Starting',
  running: 'Working',
  waiting: 'Waiting for you',
  done: 'Finished',
  error: 'Failed',
  stopped: 'Stopped',
}

const startShortcut = formatShortcut('mod+enter').join('')

/** The agent as plain property rows, with its action under them: primary until the work is in review or over (quietAgentAction). */
function AgentBlock({ task, account, quiet }: { task: Task; account: ReactNode; quiet: boolean }) {
  const { agent } = task
  const busy = isAgentBusy(task)
  const resumable = isResumable(task)
  const now = useNow(busy ? 1000 : 30_000)
  const started = agent.startedAt ? Date.parse(agent.startedAt) : undefined
  const ended = agent.finishedAt ? Date.parse(agent.finishedAt) : busy ? now : undefined
  // Starting before what it builds on is merged is allowed; the button says so.
  const waiting = useWaiting(task)
  const early = waiting && !busy && agent.state === 'idle'

  return (
    <Section>
      <Row label="Agent">
        <span className="task-sidebar__value task-agent" data-state={agent.state}>
          <Avatar name="Tanomu" kind="agent" size={16} live={busy} />
          <span className="task-agent__name">Tanomu</span>
          <span className="task-agent__state">
            <Morph>{early && task.startWhenUnblocked ? `Waits for ${waiting.keys}` : stateLabels[agent.state]}</Morph>
          </span>
        </span>
      </Row>
      {account}
      {/* What the agent is doing now is the live row in the thread, not repeated here. */}
      {started && agent.startedAt && (
        <Row label="Started">
          <span className="task-sidebar__value task-sidebar__stat" title={fullDate(agent.startedAt)}>
            {timeAgo(agent.startedAt, now)}
            {ended && <span className="task-sidebar__muted"> · {formatDuration(ended - started)}</span>}
          </span>
        </Row>
      )}
      {agent.costUsd !== undefined && (
        <Row label="Cost">
          <span className="task-sidebar__value task-sidebar__stat">{formatCost(agent.costUsd)}</span>
        </Row>
      )}
      {/* While it can be stopped, Stop is in the task's header, which shows with the Stage open too. */}
      {!canStop(agent) && (
        <div className="task-agent__action">
          <Button
            variant={quiet ? 'secondary' : 'primary'}
            icon={agent.state === 'idle' || resumable ? <Play /> : <RotateCcw />}
            shortcut={startShortcut}
            onClick={() => void startOrResume(task.id)}
          >
            {early ? 'Start anyway' : agent.state === 'idle' ? 'Start agent' : resumable ? 'Resume' : 'Run again'}
          </Button>
        </div>
      )}
    </Section>
  )
}

const accountSources: Record<AccountSource, string> = { task: 'chosen', started: 'started here', project: 'project', active: 'new work' }

/**
 * The Claude account the task runs on, when there is more than one. Picking one keeps the task on it; the next run
 * resumes the same conversation there (a running agent finishes on the account it started on).
 */
function AccountRow({ task, project, open, onOpenChange }: { task: Task; project: Project; open: boolean; onOpenChange: (open: boolean) => void }) {
  const settings = useScop((s) => s.settings)
  const usage = useAccountUsage()
  if (!hasSeveralAccounts(settings) || !runsOnAccount(task, settings)) return null
  const { account, source } = resolveAccount(task, project, settings)
  // A run finishes on the account it started on: a new pick applies from the next one ("next run", short enough
  // to stay on the account's line in the narrow sidebar).
  const running = task.agent.state === 'running' || task.agent.state === 'waiting'
  const later = running && task.agent.account !== undefined && task.agent.account.id !== account.id
  // Each with what's left of its plan, so the pick is an informed one (the usage dropdown has the details).
  const items = usage.map((u) => ({ value: u.account.id, label: u.account.name, description: u.summary.text, icon: <UserRound /> }))
  return (
    <Row label="Account">
      <PropertyPill
        variant="row"
        label="Choose the Claude account"
        shortcut={TASK_ACCOUNT_BINDING}
        items={items}
        selected={account.id}
        placeholder="Choose account…"
        onSelect={(accountId) => useScop.getState().updateTask(task.id, { accountId })}
        open={open}
        onOpenChange={onOpenChange}
      >
        <UserRound size={14} />
        <span className="board-pill__text">{account.name}</span>
        <span className="board-pill__muted">{later ? 'next run' : accountSources[source]}</span>
      </PropertyPill>
    </Row>
  )
}

/* ───────── Workspace ───────── */

const basename = (path: string) => path.split('/').filter(Boolean).at(-1) ?? path

function FolderRow({ task, project }: { task: Task; project: Project }) {
  const cwd = task.workspace.cwd ?? project.repoPath
  const pick = async () => {
    if (bridge.platform === 'web') return toast({ title: 'Folders need the desktop app', body: 'In the browser, agents are simulated.' })
    const path = await bridge.files.pickFolder()
    if (path) useScop.getState().updateTask(task.id, { workspace: { ...task.workspace, cwd: path } })
  }
  return (
    <Row label="Folder">
      <Tooltip label={cwd ?? 'Choose the folder the agent works in'}>
        <button type="button" className="board-pill board-pill--row" onClick={() => void pick()}>
          <Folder size={14} className={cwd ? undefined : 'board-pill__muted'} />
          <span className={cwd ? 'board-pill__text' : 'board-pill__muted'}>{cwd ? basename(cwd) : 'Choose folder'}</span>
          {cwd && !task.workspace.cwd && <span className="board-pill__muted">project</span>}
        </button>
      </Tooltip>
    </Row>
  )
}

function WorktreeRow({ task, project }: { task: Task; project: Project }) {
  const { worktree } = task.workspace
  const repo = task.workspace.cwd ?? project.repoPath
  const [busy, setBusy] = useState(false)

  if (worktree) {
    return (
      <Row label="Worktree">
        <div className="task-sidebar__value">
          <Tooltip label={`${worktree.path} · from ${worktree.base}`}>
            <span className="task-sidebar__branch">
              <GitBranch size={13} />
              <span className="board-pill__text">{worktree.branch}</span>
            </span>
          </Tooltip>
          <IconButton size="sm" icon={<X />} label="Remove worktree" onClick={() => void removeWorktree(task.id)} />
        </div>
      </Row>
    )
  }
  const create = async () => {
    setBusy(true)
    await createWorktree(task.id).catch(() => undefined)
    setBusy(false)
  }
  return (
    <Row label="Worktree">
      {repo ? (
        <button type="button" className="board-pill board-pill--row" disabled={busy} onClick={() => void create()}>
          <GitBranch size={14} className="board-pill__muted" />
          <span className="board-pill__muted">Created on start</span>
        </button>
      ) : (
        <span className="task-sidebar__none">Needs a folder</span>
      )}
    </Row>
  )
}

function SimulatorRow({ task }: { task: Task }) {
  const [devices, setDevices] = useState<SimulatorDevice[]>([])
  const { simulator } = task.workspace
  const load = () =>
    bridge.simulator
      .devices()
      .then(setDevices)
      .catch((error: Error) => toast({ title: 'Couldn’t list simulators', body: error.message }))
  // Only on a Mac with Xcode's simulators (or once one is chosen): elsewhere the row is noise.
  useEffect(() => {
    bridge.simulator.devices().then(setDevices, () => undefined)
  }, [])
  const items = devices.map((d) => ({
    value: d.udid,
    label: d.name,
    icon: <Smartphone />,
    hint: `${d.runtime.replace(/^.*SimRuntime\./, '').replace(/-/g, ' ')}${d.state === 'Booted' ? ' · Booted' : ''}`,
  }))
  if (!devices.length && !simulator) return null
  return (
    <Row label="Simulator">
      <PropertyPill
        variant="row"
        label="Choose simulator"
        items={items}
        selected={simulator?.udid}
        placeholder={devices.length ? 'Choose simulator…' : 'No simulators found'}
        onOpen={() => void load()}
        onSelect={(udid) => {
          const device = devices.find((d) => d.udid === udid)
          if (device) useScop.getState().updateTask(task.id, { workspace: { ...task.workspace, simulator: { udid, name: device.name } } })
        }}
      >
        <Smartphone size={14} className={simulator ? undefined : 'board-pill__muted'} />
        <span className={simulator ? 'board-pill__text' : 'board-pill__muted'}>{simulator?.name ?? 'Choose simulator'}</span>
      </PropertyPill>
    </Row>
  )
}

/* ───────── Layout ───────── */

function Section({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="task-sidebar__section">
      {title && <h3 className="task-sidebar__heading">{title}</h3>}
      {children}
    </section>
  )
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="task-sidebar__row">
      <span className="task-sidebar__label">{label}</span>
      <div className="task-sidebar__control">{children}</div>
    </div>
  )
}


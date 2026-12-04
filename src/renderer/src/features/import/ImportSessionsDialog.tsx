import { useEffect, useMemo, useState } from 'react'
import { ArrowDownToLine, GitBranch, GitPullRequest } from '@/ds/icons'
import type { ExternalSession, RepoSetup } from '@shared/sessions'
import { SESSION_TOOL_NAMES } from '@shared/sessions'
import { bridge } from '@/bridge'
import { Badge, Button, Dialog, DialogBody, DialogFooter, DialogHeader, EmptyState, Input, Kbd, Spinner, cx, toast } from '@/ds'
import { timeAgo } from '@/features/board/time'
import { taskKey, useScop } from '@/state/store'
import { importSession, taskForSession } from './importSession'
import './ImportSessionsDialog.css'

type Load = { state: 'loading' } | { state: 'ready'; sessions: ExternalSession[]; setup?: RepoSetup } | { state: 'failed'; message: string }

/**
 * ⌘K › Import from Claude Code or Codex: the sessions that ran in the active project's
 * folder or its worktrees. Each one picked becomes a task that continues the session.
 */
export function ImportSessionsDialog() {
  const open = useScop((s) => s.importOpen)
  const close = () => useScop.getState().setUi({ importOpen: false })
  return (
    <Dialog open={open} onClose={close} size="lg" label="Import sessions">
      <ImportSessions onClose={close} />
    </Dialog>
  )
}

function ImportSessions({ onClose }: { onClose: () => void }) {
  const project = useScop((s) => s.projects.find((p) => p.id === s.activeProjectId))
  const tasks = useScop((s) => s.tasks)
  const folder = project?.repoPath ?? (bridge.platform === 'web' ? '' : undefined)
  const [load, setLoad] = useState<Load>({ state: 'loading' })
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState<string[]>([])

  useEffect(() => {
    if (folder === undefined) return
    let live = true
    Promise.all([bridge.sessions.list(folder), bridge.sessions.setup(folder).catch(() => undefined)])
      .then(([sessions, setup]) => live && setLoad({ state: 'ready', sessions, setup }))
      .catch((error: Error) => live && setLoad({ state: 'failed', message: error.message }))
    return () => {
      live = false
    }
  }, [folder])

  const sessions = load.state === 'ready' ? load.sessions : []
  const shown = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean)
    return sessions.filter((s) => words.every((w) => `${s.title} ${s.branch ?? ''} ${s.prompts[0]}`.toLowerCase().includes(w)))
  }, [sessions, query])

  const toggle = (id: string) => setPicked((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]))

  const run = (continueNow: boolean, ids = picked) => {
    if (!project) return
    const chosen = sessions.filter((s) => ids.includes(s.id) && !taskForSession(s.id))
    if (!chosen.length) return
    const created = chosen.map((session) => importSession(project, session, { continueNow }))
    onClose()
    if (created.length === 1) useScop.getState().navigate({ kind: 'task', taskId: created[0].id })
    toast({
      title: created.length === 1 ? `Imported ${taskKey(project, created[0])}` : `Imported ${created.length} tasks`,
      body: continueNow
        ? created.length === 1
          ? 'Its agent is picking up where the session stopped.'
          : 'Their agents are picking up where the sessions stopped.'
        : 'Resume a task to carry on where its session stopped.',
    })
  }

  if (!project) return null
  return (
    <>
      <DialogHeader>
        <ArrowDownToLine size={14} />
        Continue work from Claude Code or Codex
      </DialogHeader>
      <DialogBody>
        {folder === undefined ? (
          <EmptyState title="This project has no folder">Set the project's folder in Settings, then import the sessions that ran there.</EmptyState>
        ) : load.state === 'loading' ? (
          <div className="import__loading">
            <Spinner /> Reading sessions in {folder || 'this project'}…
          </div>
        ) : load.state === 'failed' ? (
          <EmptyState title="Couldn’t read the sessions">{load.message}</EmptyState>
        ) : sessions.length === 0 ? (
          <EmptyState title="No sessions here yet">Claude Code and Codex sessions that ran in {folder} or its worktrees show up here.</EmptyState>
        ) : (
          <div
            className="import"
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing && picked.length) {
                event.preventDefault()
                run(true)
              }
            }}
          >
            <Input autoFocus value={query} placeholder="Filter by title, branch or prompt" onChange={(e) => setQuery(e.target.value)} />
            <ul className="import__list" role="listbox" aria-multiselectable aria-label="Sessions">
              {shown.map((session) => {
                const existing = taskForSession(session.id)
                const inScop = existing && tasks.includes(existing) ? existing : undefined
                const selected = picked.includes(session.id)
                return (
                  <li key={`${session.tool}:${session.id}`}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={selected}
                      disabled={!!inScop}
                      className={cx('import__row', selected && 'import__row--picked')}
                      onClick={() => toggle(session.id)}
                      onDoubleClick={() => run(true, [session.id])}
                    >
                      <span className="import__check" aria-hidden />
                      <span className="import__main">
                        <span className="import__title">{session.title}</span>
                        <span className="import__prompt">{session.lastReply ?? session.prompts.at(-1)}</span>
                      </span>
                      <span className="import__meta">
                        {inScop && <span className="import__in-scop">In Tanomu · {taskKey(project, inScop)}</span>}
                        {session.live && <Badge color="green">Active now</Badge>}
                        {!session.resumable && <Badge color="gray">{session.workedIn ? 'Starts fresh' : 'Folder gone'}</Badge>}
                        {session.prUrl && <GitPullRequest size={12} aria-label="Has a pull request" />}
                        {session.branch && (
                          <span className="import__branch">
                            <GitBranch size={12} />
                            <span>{session.branch}</span>
                          </span>
                        )}
                        <span className="import__tool">{SESSION_TOOL_NAMES[session.tool]}</span>
                        <span className="import__when">{timeAgo(session.updatedAt)}</span>
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          </div>
        )}
      </DialogBody>
      <DialogFooter>
        {load.state === 'ready' && load.setup && <SetupSummary setup={load.setup} />}
        <Button onClick={() => run(false)} disabled={!picked.length}>
          Import to Inbox
        </Button>
        <Button variant="primary" onClick={() => run(true)} disabled={!picked.length}>
          Import and continue <Kbd>↵</Kbd>
        </Button>
      </DialogFooter>
    </>
  )
}

/** What the agents will find in the folder, so a missing CLAUDE.md or skills folder is noticed before the run. */
function SetupSummary({ setup }: { setup: RepoSetup }) {
  const parts = [...setup.instructions, setup.skills ? `${setup.skills} skills` : '', setup.claudeSettings ? 'Claude settings' : '', setup.mcp ? 'MCP servers' : ''].filter(Boolean)
  return <span className="import__setup">{parts.length ? `Agents read ${parts.join(', ')}` : 'No CLAUDE.md, AGENTS.md or skills in this folder'}</span>
}

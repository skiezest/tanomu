import type { ID } from '@shared/types'
import { approveSettingOf, skipsReview } from '@shared/approval'
import { toast } from '@/ds'
import { bridge } from '@/bridge'
import { dependentsOf, openBlockers } from '@shared/blockers'
import { hasSeveralAccounts, runsOnAccount } from '@shared/accounts'
import { canGo, linkBoardOf, useScop } from '@/state/store'
import { toggleDelegate } from '@/state/strip'
import { OPEN_PR_BINDING, PROPERTIES_BINDING, PROPERTIES_PANE, STOP_AGENT_BINDING, approveTask, openPr, openTaskField, startOrResume, stopAgent, taskPrLink, toggleProperties } from '@/features/board'
import { canStop } from '@shared/agent-stop'
import { hasCommand } from '@shared/product'
import { ACCOUNTS_BINDING, ADD_ACCOUNT_BINDING, NEXT_ACCOUNT_BINDING, TASK_ACCOUNT_BINDING, addAccount, switchToNextAccount } from '@/features/accounts'
import { focusedReviewTask, focusedTask } from '@/features/board/reviewTarget'
import { ACCEPT_PROPOSAL_BINDING, DISMISS_PROPOSAL_BINDING, acceptProposal, dismissProposal, nextProposal } from '@/features/board/proposals'
import { decidePrComment, nextPrQuestion } from '@/features/board/prReview'
import { MODEL_MENU_BINDING, openModelMenu } from '@/features/board/ModelPicker'
import { TASK_LAYOUT_BINDING, foldFocusedGroup, focusedListGroup, openAllGroups, setTaskLayout } from '@/features/board/boardStore'
import { layoutOf, otherLayout } from '@/features/board/listView'
import { LOCAL_MODELS_BINDING, openLocalModels } from '@/features/settings/openLocalModels'
import {
  ADD_STEP_BINDING,
  DELETE_STEP_BINDING,
  EDIT_STEP_BINDING,
  MOVE_STEP_LEFT_BINDING,
  MOVE_STEP_RIGHT_BINDING,
  addStep,
  columnToEdit,
  confirmDeleteStep,
  editingColumn,
  moveStep,
  openStepEditor,
} from '@/features/board/steps'
import { isPaneNarrow } from '@/ds'
import { GRAPH_BINDING, toggleGraph, toggleMapsSidebar } from '@/features/maps'
import { RUN_EVAL_BINDING, STOP_EVAL_BINDING, cannotRun, createEval, openEval, runEval, runningRun, stopEval } from '@/features/evals'
import { ADD_SERVER_BINDING, REFRESH_CLAUDE_AI_BINDING, openAddServer, refreshClaudeAi } from '@/features/connectors/connectors'
import { openFolderAsProject } from './openFolder'
import { PROJECT_IMAGE_BINDING, REMOVE_PROJECT_IMAGE_BINDING, chooseProjectImage, removeProjectImage } from './projectImage'
import { canRun } from './canRun'
import { PROJECT_SWITCH_PLACES, projectSwitchId } from './projectSwitch'
import { moveBy } from '@/state/projectViews'
import { askAboutSelection, nextDelegateNews, revealDelegate, sendDelegateQueuedNow, toggleDelegatePlacement, undoLastChange } from '@/features/delegate'
import { delegateQueueKey, queueOf, sendQueuedNow, type QueueKey } from '@/features/board/queue'
import { EDIT_QUEUED_BINDING, REMOVE_QUEUED_BINDING, SEND_NOW_BINDING, editLastQueued, removeLastQueued } from '@/features/board/QueuedMessages'
import { DICTATE_BINDING, toggleFocusedDictation } from '@/features/dictation'
import { STAGE_CONTROL_BINDING, STAGE_MAC_ACCESS_BINDING, STAGE_MAC_BINDING, STAGE_TOGGLE_BINDING, isStageShowing, requestMacAccess, showMacWindow, showStage, toggleControl } from '@/features/stage'
import { reviewCommands } from '@/features/review'
import { videoCommands } from '@/features/video'
import { SNIPPET_FOCUS_BINDING, focusOpenSnippet, openSnippetShown } from '@/features/snippets'
import { signInToNotion, useIntegrations } from '@/features/links'
import { isDemo, leaveDemo, resetDemo } from '@/features/demo'
import { REFRESH_LIMITS_BINDING, SHOW_LIMITS_BINDING, refreshLimits, setLimitsOpen, useLimits } from '@/features/limits'
import { shownProviders } from '@shared/limits'
import { FIX_BINDING, canFix, fixShown } from '@/features/fixes'
import { CLEANUP_BINDING, openCleanup } from '@/features/cleanup'
import { CANCEL_INSTALL_BINDING, INSTALL_BINDING, INSTALL_LOG_BINDING, UPDATE_BINDING, canCancel, canHurry, canInstall, canRestartToUpdate, cancelInstall, cancelUpdateRestart, hurryInstall, installBuild, isWaitingToUpdate, restartToUpdate, showInstallLog, useInstall } from '@/features/shipping'

/**
 * Every action the app can take from the keyboard or the command palette.
 * Bindings are defaults; users override them in Settings › Shortcuts.
 */
export interface Command {
  id: string
  title: string
  group: 'Navigation' | 'Tasks' | 'Agent' | 'Board' | 'View' | 'Projects' | 'Review' | 'Accounts' | 'Connectors' | 'Video' | 'Evals'
  /** Default binding: "mod+k", "c", or a sequence "g b". */
  binding?: string
  /** A second, fixed binding that works beside the first: ⌘[ next to ⌘←. A command's own binding wins a clash. */
  alternate?: string
  /** Hidden from the palette when false. */
  when?: () => boolean
  /** The keys stand aside in a text field, where they mean something else (⌘← moves the caret); the palette still offers the command. */
  notWhileTyping?: boolean
  run: () => void
}

const state = () => useScop.getState()
const currentTaskId = () => {
  const s = state()
  return s.view.kind === 'task' ? s.view.taskId : s.focusedTaskId
}
/** The task ⌘. stops: the open task (or the one under review), else the focused card, while its agent can be stopped. */
const stopTarget = () => {
  const s = state()
  const id = s.view.kind === 'task' || s.view.kind === 'review' ? s.view.taskId : s.focusedTaskId
  const task = s.tasks.find((t) => t.id === id)
  return task && canStop(task.agent) ? task : undefined
}
const activeProject = () => state().projects.find((p) => p.id === state().activeProjectId)
/** A map is open: the maps view of a project that has maps. */
const openMap = () => {
  const view = state().view
  return view.kind === 'maps' && !view.evalId && (activeProject()?.maps.length ?? 0) > 0
}
const openTask = () => {
  const view = state().view
  return view.kind === 'task' ? state().tasks.find((t) => t.id === view.taskId) : undefined
}
/** The open task, when it waits in Review for your verdict. */
const openReviewTask = () => (state().view.kind === 'task' ? focusedReviewTask() : undefined)
/** The open proposal Y and N act on, on the open task: a card on the board shows it only as an icon, so it isn't decided from there. */
const proposalTarget = () => {
  const id = openTask()?.id
  const proposal = nextProposal(state().tasks.find((t) => t.id === id))
  return id && proposal ? { taskId: id, entryId: proposal.id } : undefined
}
/**
 * The queue the queue commands act on: the Delegate's while you're in it, otherwise the open
 * task's, otherwise the open Delegate's. Only one with messages waiting.
 */
const queueTarget = (): { key: QueueKey; sendNow: (id?: ID) => void } | undefined => {
  const s = state()
  const delegateKey = delegateQueueKey(s.activeProjectId)
  const delegate = s.delegateOpen && queueOf(delegateKey).length ? { key: delegateKey, sendNow: (id?: ID) => void sendDelegateQueuedNow(s.activeProjectId, id) } : undefined
  const taskId = currentTaskId()
  const task = taskId && queueOf(taskId).length ? { key: taskId, sendNow: (id?: ID) => void sendQueuedNow(taskId, id) } : undefined
  const inDelegate = typeof document !== 'undefined' && !!document.activeElement?.closest('.delegate-island')
  return inDelegate ? (delegate ?? task) : (task ?? delegate)
}
/** The PR comment Y and N act on, once no note proposal is waiting. */
const prCommentTarget = () => {
  const id = currentTaskId()
  const task = state().tasks.find((t) => t.id === id)
  const comment = !nextProposal(task) ? nextPrQuestion(task) : undefined
  return id && comment ? { taskId: id, entryId: comment.id } : undefined
}
/** The pull request of the open task, or of the focused card on the board. */
const prTarget = () => {
  const found = focusedTask()
  return found && taskPrLink(found.task)
}
/**
 * The task ⇧B opens from the open task (or the focused card): the one it waits on, the first not merged yet,
 * else the first it was linked to; with none, the first task waiting on it.
 */
const linkTarget = () => {
  const task = focusedTask()?.task
  if (!task) return undefined
  const live = (task.blockedBy ?? []).filter((id) => state().tasks.some((t) => t.id === id))
  if (live.length) return openBlockers(task, linkBoardOf(state()))[0]?.task.id ?? live[0]
  return dependentsOf(task.id, state().tasks)[0]?.id
}
/** The board is showing, with its columns (an empty board shows a welcome instead). */
const onBoard = () => {
  const s = state()
  return s.view.kind === 'board' && s.tasks.some((t) => t.projectId === s.activeProjectId)
}
const cycleTheme = () => {
  const next = state().settings.theme === 'dark' ? 'light' : 'dark'
  state().updateSettings({ theme: next })
}

/**
 * A dialog edits something in the current project (a new task's status and labels, an import), so switching
 * project behind it waits until it closes. The palette and the cheat sheet only list things: a switch closes them.
 */
const canSwitchProject = () => {
  const { paletteOpen, shortcutsOpen } = state()
  return paletteOpen || shortcutsOpen || !document.querySelector('[aria-modal="true"]')
}
const switchProject = (projectId: ID) => {
  state().setUi({ paletteOpen: false, shortcutsOpen: false })
  if (projectId !== state().activeProjectId) state().setProject(projectId)
}

/** Settings › Skip review for the project you are in, with a toast that says where it now stands. */
const toggleSkipReview = () => {
  const project = activeProject()
  if (!project) return
  const skipReview = !skipsReview(project)
  state().updateProject(project.id, { onApprove: { ...approveSettingOf(project), skipReview } })
  toast({
    title: skipReview ? `${project.name} skips review` : `${project.name} reviews again`,
    body: skipReview ? 'Finished tasks go straight to Done, Tanomu approving them itself.' : 'Finished tasks stop in Review for you again.',
  })
}

/** The project you are in moves one place in the project list (and so takes the next ⌘ number). */
const moveProject = (step: -1 | 1) => {
  const { projects, activeProjectId, reorderProjects } = state()
  const order = projects.map((p) => p.id)
  const next = moveBy(order, activeProjectId, step)
  if (next !== order) reorderProjects(next)
}

const hasLimits = () => shownProviders(useLimits.getState().limits).length > 0

/** The binding that switches to the project at this place in the list, if it has one. */
export function projectSwitchBinding(place: number): string | undefined {
  const command = commands.find((c) => c.id === projectSwitchId(place))
  return command && bindingFor(command)
}

const allCommands: Command[] = [
  // First, and only while a video has the keyboard (or fills the window): Space plays it and ←/→ seek, even on the Review screen.
  ...videoCommands,
  // Next, so the Review screen's single keys (j, n, c, a, r, ⌘↵) win while it is open.
  ...reviewCommands,
  { id: 'palette.open', title: 'Open command palette', group: 'View', binding: 'mod+k', run: () => state().setUi({ paletteOpen: true }) },
  { id: 'shortcuts.open', title: 'Keyboard shortcuts', group: 'View', binding: '?', run: () => state().setUi({ shortcutsOpen: true }) },
  // Only mind maps have a sidebar; everywhere else the top bar's switch does its job.
  {
    id: 'sidebar.toggle',
    title: 'Toggle mind maps sidebar',
    group: 'View',
    binding: 'mod+\\',
    when: () => state().view.kind === 'maps',
    run: toggleMapsSidebar,
  },
  // With text selected in a note, ⌘J opens the Delegate with the passage quoted instead of toggling it.
  // Waiting at the maps' right edge (state/strip.ts), it slides into view rather than closing.
  { id: 'delegate.toggle', title: 'Talk to the Delegate', group: 'Agent', binding: 'mod+j', run: () => askAboutSelection() || toggleDelegate() },
  { id: 'delegate.placement', title: 'Dock or float the Delegate', group: 'Agent', binding: 'mod+shift+j', run: toggleDelegatePlacement },
  { id: 'delegate.undo', title: 'Undo the Delegate’s last change', group: 'Agent', run: () => void undoLastChange() },
  // Each project has its own Delegate; this goes to one that said something you haven't seen.
  { id: 'delegate.news', title: 'Go to Delegate news in another project', group: 'Agent', binding: 'g n', when: () => nextDelegateNews() !== undefined, run: () => revealDelegate(nextDelegateNews()) },
  { id: 'theme.toggle', title: 'Switch light / dark theme', group: 'View', binding: 'mod+shift+l', run: cycleTheme },

  // While typing, ⌘← and ⌘→ move the caret to the line's start and end (and ⌘[ / ⌘] indent). The mouse's side buttons and swipes: useHistoryGestures.
  { id: 'go.back', title: 'Go back', group: 'Navigation', binding: 'mod+left', alternate: 'mod+[', notWhileTyping: true, when: () => canGo(state(), 'back'), run: () => state().goBack() },
  { id: 'go.forward', title: 'Go forward', group: 'Navigation', binding: 'mod+right', alternate: 'mod+]', notWhileTyping: true, when: () => canGo(state(), 'forward'), run: () => state().goForward() },
  { id: 'go.board', title: 'Go to board', group: 'Navigation', binding: 'g b', run: () => state().navigate({ kind: 'board' }) },
  { id: 'go.agents', title: 'Go to agents', group: 'Navigation', binding: 'g a', run: () => state().navigate({ kind: 'agents' }) },
  { id: 'go.maps', title: 'Go to mind maps', group: 'Navigation', binding: 'g m', run: () => state().navigate({ kind: 'maps' }) },
  { id: 'go.settings', title: 'Open settings', group: 'Navigation', binding: 'mod+,', run: () => state().navigate({ kind: 'settings' }) },
  { id: 'go.agentSettings', title: 'Open agent settings', group: 'Navigation', binding: 'g r', run: () => state().navigate({ kind: 'settings', section: 'agents' }) },
  { id: 'go.projectSettings', title: 'Open project settings', group: 'Navigation', binding: 'g j', run: () => state().navigate({ kind: 'settings', section: 'project' }) },
  { id: 'go.connectors', title: 'Open connectors', group: 'Navigation', binding: 'g c', run: () => state().navigate({ kind: 'settings', section: 'integrations' }) },
  { id: 'connectors.add', title: 'Add an MCP server…', group: 'Connectors', binding: ADD_SERVER_BINDING, run: openAddServer },
  {
    id: 'connectors.refreshClaudeAi',
    title: 'Check claude.ai connectors again',
    group: 'Connectors',
    binding: REFRESH_CLAUDE_AI_BINDING,
    when: () => bridge.platform !== 'remote',
    run: () => void refreshClaudeAi().catch(() => undefined),
  },
  { id: 'go.localModels', title: 'Set up local models', group: 'Navigation', binding: LOCAL_MODELS_BINDING, run: openLocalModels },
  {
    id: 'links.signInNotion',
    title: 'Sign in to Notion (pasted links and agents)',
    group: 'Navigation',
    when: () => bridge.platform !== 'remote' && useIntegrations.getState().status?.notion.connected !== true,
    run: () => void signInToNotion().catch((error: unknown) => toast({ title: 'Couldn’t sign in to Notion', body: error instanceof Error ? error.message : String(error) })),
  },
  { id: 'go.design', title: 'Open design system', group: 'Navigation', binding: 'g d', run: () => state().navigate({ kind: 'settings', section: 'design' }) },
  { id: 'go.devices', title: 'Open machines', group: 'Navigation', run: () => state().navigate({ kind: 'settings', section: 'devices' }) },
  { id: 'go.accounts', title: 'Open Claude accounts', group: 'Accounts', binding: ACCOUNTS_BINDING, run: () => state().navigate({ kind: 'settings', section: 'accounts' }) },
  { id: 'account.add', title: 'Add a Claude account…', group: 'Accounts', binding: ADD_ACCOUNT_BINDING, run: () => void addAccount() },
  {
    id: 'account.next',
    title: 'Switch the account new work runs on',
    group: 'Accounts',
    binding: NEXT_ACCOUNT_BINDING,
    when: () => hasSeveralAccounts(state().settings),
    run: switchToNextAccount,
  },
  {
    id: 'task.account',
    title: 'Choose the task’s Claude account',
    group: 'Accounts',
    binding: TASK_ACCOUNT_BINDING,
    when: () => {
      const task = openTask()
      return !!task && hasSeveralAccounts(state().settings) && runsOnAccount(task, state().settings)
    },
    run: () => openTaskField('account'),
  },
  { id: 'go.guide', title: 'Getting started', group: 'Navigation', run: () => state().navigate({ kind: 'guide' }) },
  // The machine dropdown at the window's bottom left, which holds plan usage; reading again needs a signed-in provider.
  { id: 'limits.show', title: 'Show machine and plan usage (Claude and Codex limits)', group: 'Agent', binding: SHOW_LIMITS_BINDING, run: () => setLimitsOpen(!useLimits.getState().open) },
  { id: 'limits.refresh', title: 'Read plan usage again', group: 'Agent', binding: REFRESH_LIMITS_BINDING, when: hasLimits, run: () => void refreshLimits(true) },
  { id: 'project.sample', title: 'Add sample project', group: 'Projects', run: () => state().addSampleProject() },
  { id: 'demo.open', title: 'Open demo workspace (fake data, for presentations)', group: 'View', when: () => !isDemo, run: () => void bridge.demo.open() },
  { id: 'demo.reset', title: 'Reset the demo', group: 'View', when: () => isDemo, run: resetDemo },
  { id: 'demo.leave', title: 'Leave the demo', group: 'View', when: () => isDemo, run: leaveDemo },
  // A downloaded update: restart once agents finish, then the same keys skip the wait. Listed before Install from source, so ⌘⇧U restarts
  // into a downloaded release first (a release build has no source to install anyway).
  { id: 'update.restart', title: 'Restart to update Tanomu (waits for running agents)', group: 'View', binding: UPDATE_BINDING, when: canRestartToUpdate, run: () => restartToUpdate() },
  { id: 'update.now', title: 'Restart now to update, without waiting for agents', group: 'View', binding: UPDATE_BINDING, when: isWaitingToUpdate, run: () => restartToUpdate(true) },
  { id: 'update.cancel', title: 'Cancel the restart to update', group: 'View', binding: CANCEL_INSTALL_BINDING, when: () => isWaitingToUpdate() && !editingColumn(), run: cancelUpdateRestart },
  { id: 'install.start', title: 'Install Tanomu from its source checkout', group: 'View', binding: INSTALL_BINDING, when: canInstall, run: installBuild },
  // The same keys again while Scop waits for agents or counts down to its restart.
  { id: 'install.now', title: 'Restart now to finish installing Tanomu', group: 'View', binding: INSTALL_BINDING, when: canHurry, run: hurryInstall },
  // The button under the problem on screen (Sign in…, Install GitHub CLI), from the keyboard.
  { id: 'fix.run', title: 'Fix the problem shown (sign in, install, open the page)', group: 'Agent', binding: FIX_BINDING, when: canFix, run: fixShown },
  // What Scop can remove when the Mac runs low on space: finished worktrees, build output, the previous build, caches.
  { id: 'disk.cleanup', title: 'Free up disk space…', group: 'View', binding: CLEANUP_BINDING, when: () => bridge.platform !== 'remote', run: openCleanup },
  // ⌘⇧⌫ is also Delete step: with a step's editor open, the key is the step's.
  { id: 'install.cancel', title: 'Cancel installing Tanomu', group: 'View', binding: CANCEL_INSTALL_BINDING, when: () => canCancel() && !editingColumn(), run: cancelInstall },
  {
    id: 'install.log',
    title: 'Show the install log',
    group: 'View',
    binding: INSTALL_LOG_BINDING,
    when: () => bridge.platform === 'electron' && !!useInstall.getState().status?.source,
    run: showInstallLog,
  },

  // ⌘N beside C: what File › New Task shows, and what a Mac user tries first.
  { id: 'task.create', title: 'Create task', group: 'Tasks', binding: 'c', alternate: 'mod+n', run: () => state().setUi({ createTaskOpen: true }) },
  { id: 'task.import', title: 'Import from Claude Code or Codex…', group: 'Tasks', binding: 'i', run: () => state().setUi({ importOpen: true }) },
  {
    id: 'task.close',
    title: 'Close task',
    group: 'Tasks',
    binding: 'escape',
    when: () => state().view.kind === 'task',
    run: () => state().navigate({ kind: 'board' }),
  },
  {
    id: 'task.openPr',
    title: 'Open the pull request on GitHub',
    group: 'Tasks',
    binding: OPEN_PR_BINDING,
    when: () => !!prTarget(),
    run: () => {
      const pr = prTarget()
      if (pr) openPr(pr)
    },
  },

  {
    id: 'task.openLink',
    title: 'Open the task it is blocked by, or blocks',
    group: 'Navigation',
    binding: 'shift+b',
    when: () => !!linkTarget(),
    run: () => {
      const id = linkTarget()
      if (id) state().navigate({ kind: 'task', taskId: id })
    },
  },

  {
    id: 'agent.start',
    title: 'Start agent on task',
    group: 'Agent',
    binding: 'mod+enter',
    when: () => !!currentTaskId(),
    run: () => {
      const id = currentTaskId()
      if (id) void startOrResume(id)
    },
  },
  {
    id: 'agent.stop',
    title: 'Stop agent',
    group: 'Agent',
    binding: STOP_AGENT_BINDING,
    // Whenever the task's agent is alive or on its way (shared/agent-stop.ts), in any column; the menu bar dims it otherwise.
    when: () => !!stopTarget(),
    run: () => {
      const task = stopTarget()
      if (task) void stopAgent(task.id)
    },
  },
  {
    id: 'queue.sendNow',
    title: 'Send the queued message now, interrupting the agent',
    group: 'Agent',
    binding: SEND_NOW_BINDING,
    when: () => !!queueTarget(),
    run: () => queueTarget()?.sendNow(),
  },
  {
    id: 'queue.editLast',
    title: 'Edit the last queued message',
    group: 'Agent',
    binding: EDIT_QUEUED_BINDING,
    when: () => !!queueTarget(),
    run: () => {
      const target = queueTarget()
      if (target) editLastQueued(target.key)
    },
  },
  {
    id: 'queue.removeLast',
    title: 'Remove the last queued message',
    group: 'Agent',
    binding: REMOVE_QUEUED_BINDING,
    // ⌥⌫ deletes a word while typing; the palette still offers it.
    notWhileTyping: true,
    when: () => !!queueTarget(),
    run: () => {
      const target = queueTarget()
      if (target) removeLastQueued(target.key)
    },
  },
  // Approving and replying happen on the task page, where the work can be seen; a card in Review only says it's ready.
  {
    id: 'review.approve',
    title: 'Approve the work in review',
    group: 'Agent',
    binding: 'a',
    when: () => !!openReviewTask(),
    run: () => {
      const task = openReviewTask()
      if (task) void approveTask(task.id)
    },
  },
  {
    id: 'review.sendBack',
    title: 'Reply to the agent in review: ask something or ask for a change',
    group: 'Agent',
    binding: 'r',
    when: () => !!openReviewTask(),
    run: () => {
      if (openReviewTask()) document.querySelector<HTMLTextAreaElement>('.task-composer__input')?.focus()
    },
  },
  {
    id: 'stage.toggle',
    title: 'Show or hide the Stage',
    group: 'View',
    binding: STAGE_TOGGLE_BINDING,
    when: () => !!openTask(),
    run: () => {
      const task = openTask()
      if (task) showStage(task.id, !isStageShowing(task))
    },
  },
  {
    id: 'task.properties',
    title: 'Show or hide the task’s properties',
    group: 'View',
    binding: PROPERTIES_BINDING,
    // Beside a roomy task they always show; a narrow one keeps them behind this.
    when: () => !!openTask() && isPaneNarrow(PROPERTIES_PANE),
    run: toggleProperties,
  },
  {
    id: 'maps.graph',
    title: 'Open or hide the graph',
    group: 'View',
    binding: GRAPH_BINDING,
    // Beside the open note, or over it while the map is too narrow.
    when: openMap,
    run: toggleGraph,
  },
  {
    id: 'maps.all',
    title: 'Show all mind maps',
    group: 'Navigation',
    // The sidebar's way out of a map, like Finder's ⌘↑ to the enclosing folder: a step Back undoes, like its ‹.
    // While typing, ⌘↑ moves the caret to the note's start.
    binding: 'mod+up',
    notWhileTyping: true,
    when: () => {
      const view = state().view
      return openMap() && view.kind === 'maps' && !view.allMaps
    },
    run: () => {
      const view = state().view
      if (view.kind === 'maps') state().navigate({ ...view, allMaps: true })
    },
  },
  // Evals compare two setups of the project's maps and skills (features/evals). ⌘↩ runs from any field of the open
  // eval, since its fields are where you'd be when you want to try your edit; ⌘. stops it, as it stops an agent.
  { id: 'eval.new', title: 'New eval: compare two setups of the maps and skills', group: 'Evals', run: () => void createEval(state().activeProjectId) },
  {
    id: 'eval.run',
    title: 'Run the eval',
    group: 'Evals',
    binding: RUN_EVAL_BINDING,
    when: () => {
      const open = openEval()
      return !!open && !cannotRun(open.evaluation)
    },
    run: () => {
      const open = openEval()
      if (open) void runEval(open.projectId, open.evaluation.id)
    },
  },
  {
    id: 'eval.stop',
    title: 'Stop the eval',
    group: 'Evals',
    binding: STOP_EVAL_BINDING,
    when: () => !!runningRun(openEval()?.evaluation),
    run: () => {
      const open = openEval()
      if (open) stopEval(open.projectId, open.evaluation.id)
    },
  },
  {
    id: 'stage.control',
    title: 'Take over the Stage / hand it back',
    group: 'Agent',
    binding: STAGE_CONTROL_BINDING,
    when: () => {
      const task = openTask()
      return !!task && isStageShowing(task)
    },
    run: () => {
      const task = openTask()
      if (task) void toggleControl(task.id)
    },
  },
  {
    id: 'stage.mac',
    title: 'Show the Mac window on the Stage',
    group: 'View',
    binding: STAGE_MAC_BINDING,
    when: () => !!openTask(),
    run: () => {
      const task = openTask()
      if (task) showMacWindow(task.id)
    },
  },
  {
    id: 'stage.macAccess',
    title: 'Allow Mac window control in System Settings',
    group: 'Agent',
    binding: STAGE_MAC_ACCESS_BINDING,
    run: () => void requestMacAccess(),
  },
  {
    id: 'snippet.focus',
    title: 'Answer the snippet waiting for you',
    group: 'Agent',
    binding: SNIPPET_FOCUS_BINDING,
    notWhileTyping: true,
    when: openSnippetShown,
    run: focusOpenSnippet,
  },
  {
    id: 'proposal.accept',
    title: 'Accept the proposed note update',
    group: 'Agent',
    binding: ACCEPT_PROPOSAL_BINDING,
    when: () => !!proposalTarget(),
    run: () => {
      const target = proposalTarget()
      if (target) void acceptProposal(target.taskId, target.entryId)
    },
  },
  {
    id: 'proposal.dismiss',
    title: 'Dismiss the proposed note update',
    group: 'Agent',
    binding: DISMISS_PROPOSAL_BINDING,
    when: () => !!proposalTarget(),
    run: () => {
      const target = proposalTarget()
      if (target) dismissProposal(target.taskId, target.entryId)
    },
  },
  {
    id: 'pr.fix',
    title: 'Fix the review comment',
    group: 'Agent',
    binding: ACCEPT_PROPOSAL_BINDING,
    when: () => !!prCommentTarget(),
    run: () => {
      const target = prCommentTarget()
      if (target) decidePrComment(target.taskId, target.entryId, 'fix')
    },
  },
  {
    id: 'pr.skip',
    title: 'Skip the review comment',
    group: 'Agent',
    binding: DISMISS_PROPOSAL_BINDING,
    when: () => !!prCommentTarget(),
    run: () => {
      const target = prCommentTarget()
      if (target) decidePrComment(target.taskId, target.entryId, 'skip')
    },
  },
  {
    // The id stays task.effort, so a binding someone changed keeps working.
    id: 'task.effort',
    title: 'Choose model and effort for this task',
    group: 'Agent',
    binding: MODEL_MENU_BINDING,
    // Its menu is in the open task's message box, with Claude Code's levels or the Codex model's own.
    when: () => !!openTask(),
    run: openModelMenu,
  },
  {
    id: 'dictation.toggle',
    title: 'Dictate into the message box',
    group: 'Agent',
    binding: DICTATE_BINDING,
    run: toggleFocusedDictation,
  },

  {
    id: 'board.layout',
    title: 'Show tasks as a list or a board',
    group: 'View',
    binding: TASK_LAYOUT_BINDING,
    // ⌘B is bold in a text field.
    notWhileTyping: true,
    when: () => state().view.kind === 'board' && !!activeProject(),
    run: () => setTaskLayout(otherLayout(layoutOf(activeProject()))),
  },
  {
    id: 'list.foldGroup',
    title: 'Fold the focused task’s group',
    group: 'Board',
    binding: 'alt+left',
    notWhileTyping: true,
    when: () => onBoard() && layoutOf(activeProject()) === 'list' && !!focusedListGroup(activeProject(), state().focusedTaskId),
    run: () => foldFocusedGroup(activeProject()!),
  },
  {
    id: 'list.openGroups',
    title: 'Open every folded group',
    group: 'Board',
    binding: 'alt+right',
    notWhileTyping: true,
    when: () => onBoard() && layoutOf(activeProject()) === 'list' && !!activeProject()?.collapsedGroups?.length,
    run: () => openAllGroups(activeProject()!),
  },
  {
    id: 'step.edit',
    title: 'Edit the step',
    group: 'Board',
    binding: EDIT_STEP_BINDING,
    when: () => onBoard() && !editingColumn() && !!columnToEdit(),
    run: () => {
      const column = columnToEdit()
      if (column) openStepEditor(column.id)
    },
  },
  {
    id: 'step.add',
    title: 'Add a process step',
    group: 'Board',
    binding: ADD_STEP_BINDING,
    when: onBoard,
    run: () => addStep(editingColumn()?.id),
  },
  {
    id: 'step.moveLeft',
    title: 'Move the step left',
    group: 'Board',
    binding: MOVE_STEP_LEFT_BINDING,
    when: () => onBoard() && !!editingColumn(),
    run: () => {
      const column = editingColumn()
      if (column) moveStep(column.id, -1)
    },
  },
  {
    id: 'step.moveRight',
    title: 'Move the step right',
    group: 'Board',
    binding: MOVE_STEP_RIGHT_BINDING,
    when: () => onBoard() && !!editingColumn(),
    run: () => {
      const column = editingColumn()
      if (column) moveStep(column.id, 1)
    },
  },
  {
    id: 'step.delete',
    title: 'Delete the step…',
    group: 'Board',
    binding: DELETE_STEP_BINDING,
    when: () => onBoard() && !!editingColumn(),
    run: () => {
      const column = editingColumn()
      if (column) confirmDeleteStep(column.id)
    },
  },

  {
    id: 'project.next',
    title: 'Switch to next project',
    group: 'Projects',
    binding: 'mod+shift+]',
    when: () => state().projects.length > 1 && canSwitchProject(),
    run: () => {
      const { projects, activeProjectId } = state()
      const index = projects.findIndex((p) => p.id === activeProjectId)
      switchProject(projects[(index + 1) % projects.length].id)
    },
  },
  {
    id: 'project.previous',
    title: 'Switch to previous project',
    group: 'Projects',
    binding: 'mod+shift+[',
    when: () => state().projects.length > 1 && canSwitchProject(),
    run: () => {
      const { projects, activeProjectId } = state()
      const index = projects.findIndex((p) => p.id === activeProjectId)
      switchProject(projects[(index - 1 + projects.length) % projects.length].id)
    },
  },
  // ⌘1–9 pick a project by its place in the list; they work while typing too, like every chord with ⌘.
  ...Array.from({ length: PROJECT_SWITCH_PLACES }, (_, place): Command => ({
    id: projectSwitchId(place),
    title: `Switch to project ${place + 1}`,
    group: 'Projects',
    binding: `mod+${place + 1}`,
    when: () => state().projects.length > place && canSwitchProject(),
    run: () => {
      const project = state().projects[place]
      if (project) switchProject(project.id)
    },
  })),
  // A new project becomes the current one, so it waits for a dialog like a switch does.
  { id: 'project.new', title: 'New project…', group: 'Projects', binding: 'mod+shift+n', when: canSwitchProject, run: () => state().setUi({ paletteOpen: false, shortcutsOpen: false, newProjectOpen: true }) },
  { id: 'project.moveUp', title: 'Move project up the list', group: 'Projects', binding: 'mod+alt+up', when: () => state().projects.length > 1, run: () => moveProject(-1) },
  { id: 'project.moveDown', title: 'Move project down the list', group: 'Projects', binding: 'mod+alt+down', when: () => state().projects.length > 1, run: () => moveProject(1) },
  {
    id: 'project.skipReview',
    title: 'Skip review in this project (on / off)',
    group: 'Projects',
    binding: 'mod+alt+r',
    when: () => !!activeProject(),
    run: toggleSkipReview,
  },
  {
    id: 'project.image',
    title: 'Choose project image…',
    group: 'Projects',
    binding: PROJECT_IMAGE_BINDING,
    when: () => !!activeProject(),
    run: () => void chooseProjectImage(state().activeProjectId),
  },
  {
    id: 'project.removeImage',
    title: 'Remove project image',
    group: 'Projects',
    binding: REMOVE_PROJECT_IMAGE_BINDING,
    when: () => !!activeProject()?.image,
    run: () => removeProjectImage(state().activeProjectId),
  },
  {
    id: 'project.reveal',
    title: 'Show project folder in Finder',
    group: 'Projects',
    when: () => bridge.platform === 'electron' && !!activeProject()?.repoPath,
    run: () => {
      const folder = activeProject()?.repoPath
      if (folder) void bridge.files.reveal(folder)
    },
  },
  {
    id: 'project.openFolder',
    title: 'Open folder as project…',
    group: 'Projects',
    binding: 'mod+o',
    when: () => bridge.platform === 'electron',
    run: async () => {
      const folder = await bridge.files.pickFolder()
      if (folder) await openFolderAsProject(folder)
    },
  },
  {
    id: 'project.folder',
    title: 'Set project codebase folder…',
    group: 'Projects',
    when: () => bridge.platform === 'electron',
    run: async () => {
      const folder = await bridge.files.pickFolder()
      if (folder) state().updateProject(state().activeProjectId, { repoPath: folder })
    },
  },
]

/** The commands this build has: without the board's, task's and Delegate's while the board is off (shared/product). */
export const commands: Command[] = allCommands.filter((command) => hasCommand(command.id))

/** The binding in effect for a command: the user's override, else the default. */
export function bindingFor(command: Command): string | undefined {
  const override = state().settings.keybindings[command.id]
  return override === '' ? undefined : (override ?? command.binding)
}

/** The command a chord runs: one bound to it, else one that takes it as its alternate. */
export function commandFor(chord: string, typing = false): Command | undefined {
  const ready = commands.filter((c) => canRun(c, typing))
  return ready.find((c) => bindingFor(c) === chord) ?? ready.find((c) => c.alternate === chord)
}

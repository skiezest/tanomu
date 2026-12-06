import type { TaskMessage } from '@shared/delegate-tasks'
import type { AgentCheck, AgentEvent, AgentRunRequest, DelegateEvent, DelegateToolResult, ScopBridge } from '@shared/bridge'
import { createWebFixes } from './webFixes'
import { createWebConnectors } from './webConnectors'
import { createWebLinks } from './webLinks'
import type { Attachment, Workspace } from '@shared/types'
import { MAIN_ACCOUNT_ID, limitAccounts, resolveAccount, type AccountStatus } from '@shared/accounts'
import { newId, now } from '@/state/ids'
import { demoAnswerPermission, runDemoAgent } from './demoAgent'
import { runDemoDelegate } from './demoDelegate'
import { DEMO_PROCESS_COLUMNS } from './demoProcess'
import { DEMO_CODEX_CATALOG } from './demoCodex'
import { createWebPullRequests } from './demoPullRequests'
import { createWebInstall } from './demoInstall'
import { createWebUpdates } from './demoUpdates'
import { createWebLocalModels } from './demoLocalModels'
import { isLocalModel } from '@shared/local-models'
import { createWebReview, demoGuide } from './demoReview'
import { demoSessions } from './demoSessions'
import { createWebStage } from './webStage'
import { createWebVoice } from './webVoice'
import { createWebLimits } from './demoLimits'
import { createWebEvals } from './demoEvals'
import { createWebDisk } from './demoDisk'
import { pickImageInBrowser } from './pickImage'
import { DEMO_STORAGE_KEY, demoGlass, isDemo } from '@/features/demo/mode'
import { demoChangeFor } from '@/features/demo/workspace'

// The demo keeps its own workspace, so trying things there never touches the browser preview's.
const STORAGE_KEY = isDemo ? DEMO_STORAGE_KEY : 'scop.workspace.v1'

const PREVIEW_CONNECTED_KEY = 'scop.preview.connected'
const PREVIEW_READY: AgentCheck = { ready: true, version: '(simulated)' }
const PREVIEW_ASLEEP: AgentCheck = { ready: false, action: 'signIn', problem: 'Running in a browser: agents here are simulated, and signing in connects them. The desktop app runs Claude Code.' }
const PREVIEW_FOLDER = { path: '/Users/you/Developer/focus-ios', name: 'focus-ios', isRepo: false, hasSkills: false }
// The sample workspace and the demo start connected; only a blank preview walks through setup.
const previewConnected = () => isDemo || safeStorage(() => localStorage.getItem(PREVIEW_CONNECTED_KEY)) === '1'
const DEMO_ACCOUNT_IDS = new Set(['work', 'client'])
/** Simulated sign-ins of accounts other than Main: id → email. */
const PREVIEW_ACCOUNTS_KEY = 'scop.preview.accounts'
const previewSignIns = (): Record<string, string> => {
  try {
    return JSON.parse(safeStorage(() => localStorage.getItem(PREVIEW_ACCOUNTS_KEY)) ?? '{}') as Record<string, string>
  } catch {
    return {}
  }
}

/**
 * Bridge for running the UI in a plain browser: local storage persistence and a
 * scripted demo agent. Machine-only features (git, simulator, folders) report
 * that they need the desktop app.
 */
export function createWebBridge(): ScopBridge {
  const listeners = new Set<(event: AgentEvent) => void>()
  // Declared before the limits, which read its accounts.
  let saved: Workspace | undefined
  let accountsKey = ''
  const limits = createWebLimits(() => saved?.settings)
  const emit = (event: AgentEvent) => {
    // Each step a simulated agent posts uses a little of its plan, so the top bar's meter moves while it works.
    if (event.type === 'entry') limits.spend('claude', 0.4)
    listeners.forEach((listener) => listener(event))
  }
  const running = new Map<string, () => void>()
  const delegate = createDemoDelegate()
  /** A simulated agent messages its project's Delegate, as scop_message_delegate does on the desktop. */
  const askDelegate = (task: AgentRunRequest['task'], text: string) => {
    const key = saved?.projects.find((p) => p.id === task.projectId)?.key ?? 'TASK'
    return delegate.askFromTask(task.projectId, { taskId: task.id, taskKey: `${key}-${task.number}`, taskTitle: task.title, text })
  }
  // Research tasks change no code, so their review has no diff, as on the desktop.
  const noCodeFor = (taskId: string) => (saved?.tasks.find((t) => t.id === taskId)?.kind === 'research' ? { branch: 'main', files: [] } : undefined)
  const review = createWebReview(isDemo ? demoChangeFor : noCodeFor)
  const pullRequests = createWebPullRequests()
  const localModels = createWebLocalModels(isDemo)
  const desktopOnly = (what: string) => () => Promise.reject(new Error(`${what} needs the Tanomu desktop app.`))
  const connectors = createWebConnectors()

  /** Who is "signed in" to a simulated account: Main is, others once signed in here. */
  const accountStatus = (id: string): AccountStatus => {
    if (id === MAIN_ACCOUNT_ID) return previewConnected() ? { id, signedIn: true, email: 'you@example.com', plan: 'max' } : { id, signedIn: false }
    // The demo's own accounts (Work, Client) are signed in from the start.
    const email = previewSignIns()[id] ?? (isDemo && DEMO_ACCOUNT_IDS.has(id) ? `you@${id}.example.com` : undefined)
    return email ? { id, signedIn: true, email, plan: 'max' } : { id, signedIn: false }
  }
  /** As on the desktop: the run says which account it is on, and a change of account shows in the thread. */
  const announceAccount = (request: AgentRunRequest, runId: string) => {
    const project = saved?.projects.find((p) => p.id === request.task.projectId)
    const { account } = resolveAccount(request.task, project, saved?.settings ?? {})
    const last = request.task.agent.account
    emit({ type: 'agent', taskId: request.task.id, runId, patch: { account: { id: account.id, name: account.name } } })
    if (last && last.id !== account.id) {
      emit({ type: 'entry', taskId: request.task.id, runId, entry: { kind: 'event', id: newId(), createdAt: now(), text: `Switched from ${last.name} to ${account.name}. The conversation carries on.` } })
    }
  }

  return {
    platform: 'web',

    workspace: {
      async load() {
        const raw = safeStorage(() => localStorage.getItem(STORAGE_KEY))
        saved = raw ? (JSON.parse(raw) as Workspace) : undefined
        return saved ?? null
      },
      async save(workspace) {
        saved = workspace
        // As main does: picking another account for new work shows its plan usage at once.
        const key = JSON.stringify(limitAccounts(workspace.settings))
        if (key !== accountsKey) {
          accountsKey = key
          limits.accountsChanged()
        }
        safeStorage(() => localStorage.setItem(STORAGE_KEY, JSON.stringify(workspace)))
      },
    },

    maps: {
      list: async () => [],
      write: desktopOnly('Editing files on disk'),
      remove: desktopOnly('Editing files on disk'),
      rename: desktopOnly('Editing files on disk'),
      scanSkills: async () => [],
      processColumns: async () => {
        await new Promise((resolve) => setTimeout(resolve, 1200))
        return DEMO_PROCESS_COLUMNS
      },
      defaultVault: async () => undefined,
    },

    agent: {
      async start(request) {
        const runId = newId()
        running.get(request.task.id)?.()
        announceAccount(request, runId)
        running.set(request.task.id, runDemoAgent(request, runId, emit, 'start', undefined, askDelegate))
        if (isLocalModel(request.task.model)) emit({ type: 'agent', taskId: request.task.id, runId, patch: { model: request.task.model } })
        return { runId }
      },
      async send(request) {
        const runId = newId()
        running.get(request.task.id)?.()
        announceAccount(request, runId)
        running.set(request.task.id, runDemoAgent(request, runId, emit, 'reply', pullRequests.resolve, askDelegate))
        review.applyComments(request.task.id, request.prompt, request.inReview)
        // Asked to explain the diff, the demo agent annotates the sample paywall change.
        if (request.inReview && /annotate|walk me through|explain/i.test(request.prompt)) {
          const taskId = request.task.id
          window.setTimeout(() => emit({ type: 'guide', taskId, runId, guide: demoGuide() }), 2400)
        }
        return { runId }
      },
      async stop(taskId) {
        running.get(taskId)?.()
        running.delete(taskId)
        emit({ type: 'agent', taskId, runId: '', patch: { state: 'stopped', activity: undefined, finishedAt: now(), permission: undefined } })
      },
      // The preview has no Claude Code; "signing in" connects its simulated agents, so setup can be tried end to end.
      codexCatalog: async () => DEMO_CODEX_CATALOG,
      check: async () => (previewConnected() ? PREVIEW_READY : PREVIEW_ASLEEP),
      answerPermission: async (taskId, requestId, answer) => demoAnswerPermission(taskId, requestId, answer),
      permissionRules: async () => ({}),
      removePermissionRule: async () => undefined,
      installClaude: async () => ({ ready: false, problem: 'Installing Claude Code needs the desktop app.' }),
      signInClaude: async () => {
        await new Promise((resolve) => window.setTimeout(resolve, 900))
        safeStorage(() => localStorage.setItem(PREVIEW_CONNECTED_KEY, '1'))
        return PREVIEW_READY
      },
      accountStatus: async (id) => accountStatus(id),
      async signInAccount(id) {
        await new Promise((resolve) => window.setTimeout(resolve, 900))
        const name = saved?.settings.accounts?.find((account) => account.id === id)?.name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '.') || 'second'
        if (id === MAIN_ACCOUNT_ID) safeStorage(() => localStorage.setItem(PREVIEW_CONNECTED_KEY, '1'))
        else safeStorage(() => localStorage.setItem(PREVIEW_ACCOUNTS_KEY, JSON.stringify({ ...previewSignIns(), [id]: `${name}@example.com` })))
        return accountStatus(id)
      },
      async removeAccount(id) {
        const { [id]: _gone, ...rest } = previewSignIns()
        safeStorage(() => localStorage.setItem(PREVIEW_ACCOUNTS_KEY, JSON.stringify(rest)))
      },
      interrupted: async () => [],
      ...localModels,
      onEvent(listener) {
        listeners.add(listener)
        return () => listeners.delete(listener)
      },
    },

    delegate,
    evals: createWebEvals(),

    sessions: {
      list: async () => demoSessions(),
      setup: async () => ({ instructions: ['CLAUDE.md', 'AGENTS.md'], skillDirs: ['.claude/skills'], skills: 6, claudeSettings: true, mcp: false }),
    },

    git: {
      isRepo: async () => false,
      branches: async () => [],
      worktreeAdd: desktopOnly('Git worktrees'),
      worktreeRemove: desktopOnly('Git worktrees'),
      worktreeSetup: desktopOnly('Git worktrees'),
      worktreeList: async () => [],
      mergeBranch: desktopOnly('Merging branches'),
    },

    review: {
      changes: review.changes,
      fileDiff: review.fileDiff,
      watch: review.watch,
      unwatch: review.unwatch,
      onEvent: review.onEvent,
    },

    pr: { watch: pullRequests.watch, markReady: pullRequests.markReady, merge: pullRequests.merge, onEvent: pullRequests.onEvent },

    simulator: {
      devices: async () => [],
      boot: desktopOnly('The iOS simulator'),
      screenshot: desktopOnly('The iOS simulator'),
    },

    release: {
      info: async () => ({ name: 'Tanomu', version: 'web', packaged: false }),
      ...createWebUpdates(),
      licence: async () => ({ kind: 'unconfigured' }),
      activateLicence: desktopOnly('Activating a licence'),
      removeLicence: async () => ({ kind: 'unconfigured' }),
      revealLogs: async () => undefined,
      ...createWebInstall(),
    },

    limits: { read: limits.read, refresh: limits.refresh, onChange: limits.onChange },

    demo: {
      async open() {
        window.location.assign(`${window.location.pathname}?demo`)
      },
    },

    // A browser has no menu bar to sit in.
    panel: {
      watching: async () => false,
      onWatch: () => () => undefined,
      publish: async () => undefined,
      onCall: () => () => undefined,
      settle: async () => undefined,
      ready: async () => undefined,
      onPatch: () => () => undefined,
      call: async () => undefined,
      hide: async () => undefined,
      hold: async () => undefined,
      openMain: async () => undefined,
      onShow: () => () => undefined,
    },

    native: {
      sync: async () => undefined,
      onCommand: () => () => undefined,
      onFullScreen: () => () => undefined,
    },

    appearance: {
      glass: demoGlass,
      smallTrafficLights: false,
      setTheme: async () => undefined,
    },

    // In a browser tab the browser's own swipe navigation owns the trackpad.
    gestures: {
      swipeFromScroll: async () => false,
      onSwipe: () => () => undefined,
    },

    links: createWebLinks(connectors),

    connectors,

    fixes: createWebFixes(),

    disk: createWebDisk(),

    files: {
      // A stand-in folder, so opening a project can be tried; nothing on disk is read.
      pickFolder: async () => PREVIEW_FOLDER.path,
      pathForFile: () => undefined,
      pickImage: pickImageInBrowser,
      inspectFolder: async (path) => (path === PREVIEW_FOLDER.path ? PREVIEW_FOLDER : undefined),
      onOpenFolder: () => () => undefined,
      async attach(_projectId, file): Promise<Attachment> {
        return {
          id: newId(),
          name: file.name,
          mime: file.mime,
          size: file.data.byteLength,
          url: URL.createObjectURL(new Blob([file.data], { type: file.mime })),
          kind: file.mime.startsWith('image/') ? 'image' : 'file',
          createdAt: now(),
        }
      },
      reveal: async () => undefined,
      // A browser has no save panel or file clipboard of its own: a download stands in for Save.
      async saveCopy(url, name) {
        const link = Object.assign(document.createElement('a'), { href: url, download: name })
        link.click()
        return true
      },
      copyFile: desktopOnly('Copying a file'),
    },

    voice: createWebVoice(),

    stage: createWebStage((taskId) => running.has(taskId)),
  }
}

/** The Delegate area: the scripted Delegate, one turn per project, with tool calls answered by the UI like in the desktop app. */
function createDemoDelegate(): ScopBridge['delegate'] & { askFromTask(projectId: string, message: TaskMessage): Promise<DelegateToolResult> } {
  const listeners = new Set<(event: DelegateEvent) => void>()
  const emit = (event: DelegateEvent) => listeners.forEach((listener) => listener(event))
  const pending = new Map<string, (result: DelegateToolResult) => void>()
  /** The turn in flight, by project. */
  const current = new Map<string, { turnId: string; cancel: () => void }>()

  const stop = async (projectId: string) => {
    const turn = current.get(projectId)
    if (!turn) return
    turn.cancel()
    emit({ type: 'done', turnId: turn.turnId, projectId })
    current.delete(projectId)
  }

  return {
    async send(request) {
      const { projectId } = request
      await stop(projectId)
      const cancel = runDemoDelegate(
        request,
        (event) => {
          if (event.type === 'done' && current.get(projectId)?.turnId === event.turnId) current.delete(projectId)
          emit(event)
        },
        (call) =>
          new Promise((resolve) => {
            const callId = newId()
            pending.set(callId, resolve)
            emit({ type: 'tool-call', turnId: request.turnId, projectId, callId, call })
          }),
      )
      current.set(projectId, { turnId: request.turnId, cancel })
    },
    async respond(callId, result) {
      pending.get(callId)?.(result)
      pending.delete(callId)
    },
    /** Like main's: the UI wakes the Delegate with the task's message and answers with `respond`. */
    askFromTask(projectId, message) {
      return new Promise((resolve) => {
        const callId = newId()
        pending.set(callId, resolve)
        emit({ type: 'task-message', projectId, callId, message })
      })
    },
    stop,
    reset: stop,
    // The browser build has no system notifications; the toast and the launcher's mark are enough.
    async notify() {},
    onEvent(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

/** Storage can throw in private windows; persistence is best effort in the browser. */
function safeStorage<T>(fn: () => T): T | undefined {
  try {
    return fn()
  } catch {
    return undefined
  }
}

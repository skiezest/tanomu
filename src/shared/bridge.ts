import type { CodexCatalog } from './codex-effort'
import type { SetupContext } from './setup'
import type { Fix, FixProgress, FixResult } from './fixes'
import type { CleanupProposal, CleanupResult, SpaceReport } from './cleanup'
import type { DiffGuide } from './diff-guide'
import type { ReviewBrief } from './review-brief'
import type { ReviewMaterial } from './review-materials'
import type { DelegateToolCall } from './delegate-tools'
import type { EvalEvent, EvalRunRequest } from './evals'
import type { TaskUpdate } from './delegate-updates'
import type { PeerMessage } from './delegate-peers'
import type { TaskMessage } from './delegate-tasks'
import type { IntegrationsStatus, LinkPreview, LinkService } from './links'
import type { ConnectorProjects, ConnectorsStatus, CustomConnectorInput } from './connectors'
import type { NativeCommand, NativeState } from './native'
import type { PanelCall, PanelCallResult, PanelPatch } from './panel'
import type { ColumnSuggestion } from './process'
import type { PermissionRules } from './permissions'
import type { LocalModelsStatus, LocalRuntimeId } from './local-models'
import type { PrEvent, PrWatchTarget } from './pull-requests'
import type { AppInfo, InstallStatus, LicenceStatus, UpdatePreferences, UpdateStatus } from './release'
import type { ChangedFile, FileDiff, ReviewChanges, ReviewEvent, ReviewTarget } from './review'
import type { ExternalSession, RepoSetup } from './sessions'
import type { AccountStatus } from './accounts'
import type { UsageLimits } from './limits'
import type { WorktreeSetupRequest, WorktreeSetupResult } from './worktree-setup'
import type { AgentProvider, AgentState, Attachment, ContextRead, ID, MapFile, Status, StatusCategory, Task, ThreadEntry, Workspace } from './types'

/**
 * The contract between the UI and whatever runs the work. In the desktop app the
 * Electron main process implements it over IPC (see src/preload). In a browser it
 * is implemented in-page with local storage and a simulated agent. A future remote
 * client (phone) implements it over the network against a Scop server.
 */
export interface ScopBridge {
  platform: 'electron' | 'web' | 'remote'

  workspace: {
    load(): Promise<Workspace | null>
    save(workspace: Workspace): Promise<void>
  }

  maps: {
    /** Lists markdown files of a map. `root` is the map's rootPath (skills maps / vaults). */
    list(root: string): Promise<MapFile[]>
    write(root: string, path: string, content: string): Promise<void>
    remove(root: string, path: string): Promise<void>
    rename(root: string, from: string, to: string): Promise<void>
    /** Finds skill and instruction files in a codebase. Returns paths relative to `repo`. */
    scanSkills(repo: string): Promise<MapFile[]>
    /**
     * Steps of a codebase's own process (AGENTS.md / CLAUDE.md and its skills) offered as checkpoint columns.
     * Cached until those files change; `refresh` reads them again anyway.
     */
    processColumns(repo: string, columns: Pick<Status, 'name' | 'instructions'>[], refresh?: boolean): Promise<ColumnSuggestion[]>
    /** Default vault directory for a new notes map, or undefined when files live in the workspace. */
    defaultVault(projectId: ID, mapId: ID): Promise<string | undefined>
  }

  agent: {
    start(request: AgentRunRequest): Promise<{ runId: string }>
    /** Sends a follow-up to a task's agent, resuming its session. */
    send(request: AgentRunRequest): Promise<{ runId: string }>
    stop(taskId: ID): Promise<void>
    /** Codex's models with the effort levels each takes, and the model and level its config.toml sets (see shared/codex-effort.ts). */
    codexCatalog(): Promise<CodexCatalog>
    /** Whether the agent CLI (the given provider, or the one in settings) is installed and signed in. */
    check(provider?: AgentProvider): Promise<AgentCheck>
    /** Answers a permission request: allow once, allow this kind for the rest of the task, or deny (with your words). */
    answerPermission(taskId: ID, requestId: ID, answer: PermissionAnswer): Promise<void>
    /** The standing rules "Always allow" created, by project id (see shared/permissions.ts). */
    permissionRules(): Promise<PermissionRules>
    removePermissionRule(projectId: ID, key: string): Promise<void>
    /** Downloads (or updates) Scop's own copy of Claude Code from Anthropic's npm package. */
    installClaude(): Promise<AgentCheck>
    /** Opens Anthropic's sign-in page for Claude Code (on the active account) and resolves once it finishes. */
    signInClaude(): Promise<AgentCheck>
    /** Who is signed in to a Claude account (see shared/accounts.ts). Read from `claude auth status`; never a token. */
    accountStatus(id: ID): Promise<AccountStatus>
    /** Signs a Claude account in on Anthropic's own page, into the account's own folder. Resolves once it finishes. */
    signInAccount(id: ID): Promise<AccountStatus>
    /** Signs an account other than Main out (Claude Code deletes its Keychain item) and deletes its folder. Conversations stay. */
    removeAccount(id: ID): Promise<void>
    /** The local model runtimes on this Mac (Ollama, LM Studio, a custom endpoint) and the models they serve (see shared/local-models.ts). */
    localModels(): Promise<LocalModelsStatus>
    /** Opens Ollama or LM Studio and resolves once it answers (or gives up after a few seconds). */
    startLocalRuntime(runtime: LocalRuntimeId): Promise<LocalModelsStatus>
    /** Downloads a model into Ollama and resolves when it's done; `localModels` reports its progress meanwhile. */
    pullLocalModel(name: string): Promise<LocalModelsStatus>
    /**
     * Tasks whose agent was cut off by Scop quitting, crashing or being updated: the runs recorded as still going,
     * handed out once per launch, plus any of `shownRunning` (cards saved as running) that has no run now.
     */
    interrupted(shownRunning: ID[]): Promise<ResumableTask[]>
    onEvent(listener: (event: AgentEvent) => void): () => void
  }

  /**
   * The Delegate: one conversation per project, each with its own session, so two
   * projects' turns can run side by side. A turn streams events back; tool calls
   * (create a task, answer one…) are carried out by the UI, which owns the board,
   * and their results returned with `respond`.
   */
  delegate: {
    send(request: DelegateRequest): Promise<void>
    respond(callId: string, result: DelegateToolResult): Promise<void>
    /** Interrupts the project's current turn. */
    stop(projectId: ID): Promise<void>
    /** Starts the project's conversation afresh: its Delegate forgets its session. */
    reset(projectId: ID): Promise<void>
    /**
     * Shows a system notification for something a project's Delegate said on its own, when Scop isn't
     * the focused window. Clicking it brings Scop forward and sends a `reveal` event for that project.
     */
    notify(notification: { title: string; body: string; projectId?: ID }): Promise<void>
    onEvent(listener: (event: DelegateEvent) => void): () => void
  }

  /**
   * Evals (shared/evals.ts): each test runs on two setups, in throwaway folders, and a judge checks every answer.
   * The renderer keeps the eval and its results; `onEvent` streams each answer's progress back.
   */
  evals: {
    /** Starts the run and resolves at once; it ends with a `done` event. */
    run(request: EvalRunRequest): Promise<void>
    stop(runId: ID): Promise<void>
    /** Runs still going, so a reloaded window can tell which of its runs were cut off. */
    running(): Promise<ID[]>
    onEvent(listener: (event: EvalEvent) => void): () => void
  }

  /**
   * Claude Code and Codex sessions on this Mac, read from the CLIs' own files for
   * importing as tasks. Nothing is copied; only the folder asked about is read.
   */
  sessions: {
    /** Sessions that ran in the folder or one of its worktrees, newest first. */
    list(folder: string): Promise<ExternalSession[]>
    /** What sets the folder up for agents: instruction files, skills, settings. */
    setup(folder: string): Promise<RepoSetup>
  }

  git: {
    isRepo(path: string): Promise<boolean>
    branches(repo: string): Promise<string[]>
    worktreeAdd(repo: string, branch: string, base?: string): Promise<{ path: string; branch: string; base: string }>
    worktreeRemove(repo: string, path: string): Promise<void>
    /** Runs the project's setup command in a new worktree. Resolves with how it went; a failing command doesn't reject. */
    worktreeSetup(request: WorktreeSetupRequest): Promise<WorktreeSetupResult>
    worktreeList(repo: string): Promise<{ path: string; branch: string }[]>
    /**
     * Merges a task's branch into its base on this Mac, in whichever worktree has the base checked out
     * (or by fast-forward when none does). Refuses, changing nothing, on uncommitted changes or a conflict.
     * False when the branch has no commits beyond its base, so there was nothing to merge.
     */
    mergeBranch(repo: string, branch: string, base: string, worktree: string): Promise<boolean>
  }

  /**
   * Code review of a task's worktree: what changed against its base (committed,
   * uncommitted and untracked) and each file's diff. While a review is open the
   * worktree is watched and every change pushes a new file list.
   */
  review: {
    changes(target: ReviewTarget): Promise<ReviewChanges>
    /** One file's diff against `against` (ReviewChanges.mergeBase). Large diffs come back `tooLarge` unless `full`. */
    fileDiff(target: ReviewTarget, against: string, file: Pick<ChangedFile, 'path' | 'oldPath' | 'status'>, options?: { full?: boolean }): Promise<FileDiff>
    watch(target: ReviewTarget): Promise<void>
    unwatch(taskId: ID): Promise<void>
    onEvent(listener: (event: ReviewEvent) => void): () => void
  }

  /**
   * Pull requests of tasks out for review, watched on GitHub with the user's own
   * `gh` sign-in. Each poll pushes the PR's state and the feedback still open on it.
   */
  pr: {
    /** Replaces the set of watched tasks; new ones are checked at once, all of them every minute after. */
    watch(targets: PrWatchTarget[]): Promise<void>
    /** Takes a draft pull request out of draft, so it is ready for review. */
    markReady(cwd: string, url: string): Promise<void>
    /** Merges a pull request with the first method the repository allows (squash, merge, rebase), marking a draft ready first. */
    merge(cwd: string, url: string): Promise<void>
    onEvent(listener: (event: PrEvent) => void): () => void
  }

  simulator: {
    devices(): Promise<SimulatorDevice[]>
    boot(udid: string): Promise<void>
    screenshot(udid: string): Promise<Attachment>
  }

  /**
   * Dictation: speech to text from the microphone. One session at a time; starting
   * a new one ends the previous. Every event carries the session it belongs to.
   */
  voice: {
    /** Starts listening. Resolves once the microphone is live, or with the reason it can't be. */
    start(options?: { locale?: string }): Promise<VoiceStart>
    /** Stops listening; the last words still arrive as a `final` event, then `end`. */
    stop(): Promise<void>
    onEvent(listener: (event: VoiceEvent) => void): () => void
  }

  /**
   * The Stage: the live surface an agent works on in a task (its browser, its
   * simulator), streamed as frames while the user watches, with the agent's
   * clicks and taps as `action` events. The user can take control and hand it back.
   */
  stage: {
    /** Starts streaming frames of a task's surface; call again with another surface to switch. Resolves with its state. */
    watch(taskId: ID, surface: StageSurface, options?: { simulatorUdid?: string }): Promise<StageState>
    /** Stops streaming frames for the task (the agent keeps working). */
    unwatch(taskId: ID): Promise<void>
    /** Pauses the agent's control so the user can drive. */
    takeOver(taskId: ID): Promise<StageState>
    /** Gives control back to the agent. */
    handBack(taskId: ID): Promise<StageState>
    /** The user's own input while they have control, in the surface's coordinates. */
    input(taskId: ID, surface: StageSurface, input: StageInput): Promise<void>
    /** Opens a URL in the task's browser (from the Stage's address field). */
    navigate(taskId: ID, url: string): Promise<StageState>
    /** Captures the surface as an image attachment in the project's store. */
    snapshot(taskId: ID, surface: StageSurface, projectId: ID): Promise<Attachment>
    /** Whether Scop Window Control may see and drive Mac windows; with `request`, asks macOS (and opens System Settings) for what's missing. */
    macAccess(request?: boolean): Promise<StageMacAccess>
    onEvent(listener: (event: StageEvent) => void): () => void
  }

  /**
   * Linear and Slack links: what's behind a pasted link, fetched with the user's
   * own token (kept on the machine, never in the workspace) and saved as files.
   */
  /**
   * The demo workspace: fake projects, tasks and maps for presentations and screenshots.
   * The desktop app opens it in a window of its own that has no bridge at all, so nothing
   * there can start an agent or touch the real workspace.
   */
  demo: {
    open(): Promise<void>
  }

  /** The app window's look. */
  appearance: {
    /** True when the window sits on a native translucent material (macOS vibrancy), so surfaces can be see-through. */
    glass: boolean
    /** True on macOS before 26, whose traffic lights are smaller, so the top bar starts closer to them. */
    smallTrafficLights: boolean
    /** Keeps the window's native material light or dark in step with Scop's own theme setting. */
    setTheme(theme: 'dark' | 'light' | 'system'): Promise<void>
  }

  /** The Mac around the window: menu bar, Dock, window title (see native.ts). A browser has none, and ignores it. */
  native: {
    /** Brings the menu bar, the Dock badge and the window's title up to date with the app. */
    sync(state: NativeState): Promise<void>
    /** A menu bar or Dock menu item was chosen. Choices made before the app was listening are delivered first. */
    onCommand(listener: (command: NativeCommand) => void): () => void
    /** Whether the window is full screen, where there are no traffic lights to leave room for. Called at once with the current answer. */
    onFullScreen(listener: (fullScreen: boolean) => void): () => void
  }

  /**
   * The menu bar Delegate (see panel.ts): a small panel that mirrors the main window, which
   * owns the workspace. The first group is the owner's side, the second the panel's; main
   * refuses each to the other. A browser has no panel.
   */
  panel: {
    /** Owner: whether a panel is on screen and wants patches. */
    watching(): Promise<boolean>
    /** Owner: the panel came on screen (send a full patch) or went away (stop sending). */
    onWatch(listener: (watching: boolean) => void): () => void
    /** Owner: sends what changed to the panel. */
    publish(patch: PanelPatch): Promise<void>
    /** Owner: the panel asks for an owned action to be run. */
    onCall(listener: (call: PanelCall) => void): () => void
    /** Owner: how a call ended. */
    settle(id: number, result: PanelCallResult): Promise<void>

    /** Panel: asks the owner to start over with a full patch. */
    ready(): Promise<void>
    onPatch(listener: (patch: PanelPatch) => void): () => void
    /** Panel: has the owner run an owned action, and resolves with what it returned. */
    call(name: string, args: unknown[]): Promise<unknown>
    /** Panel: puts the panel away. */
    hide(): Promise<void>
    /** Panel: keeps the panel up while a file dialog has the keyboard, until the panel has it again. */
    hold(): Promise<void>
    /** Panel: brings the main window forward and puts the panel away. */
    openMain(): Promise<void>
    /** Panel: called each time the panel comes on screen. */
    onShow(listener: () => void): () => void
  }

  /** Back and forward from the trackpad, the way the system's browsers take them (macOS). */
  gestures: {
    /** Whether a two-finger sideways swipe goes back and forward: System Settings › Trackpad › Swipe between pages, with two fingers. */
    swipeFromScroll(): Promise<boolean>
    /** A three-finger swipe, which the system hands to apps when Swipe between pages is set to use three fingers. */
    onSwipe(listener: (direction: 'back' | 'forward') => void): () => void
  }

  /** Shipping: the app's version, updates from the release feed, the licence, logs. */
  release: {
    info(): Promise<AppInfo>
    updateStatus(): Promise<UpdateStatus>
    checkForUpdates(): Promise<UpdateStatus>
    /**
     * Restart to update: restarts into the downloaded update once no agent is mid-run, waiting for
     * them meanwhile (state `waiting`). `now` restarts straight away; running agents stop cleanly and resume afterwards.
     */
    installUpdate(now?: boolean): Promise<UpdateStatus>
    /** Stops waiting to restart; the update installs on the next quit instead. */
    cancelUpdateRestart(): Promise<UpdateStatus>
    setUpdatePreferences(preferences: UpdatePreferences): Promise<UpdateStatus>
    onUpdate(listener: (status: UpdateStatus) => void): () => void
    licence(): Promise<LicenceStatus>
    /** Checks the key's signature on this Mac (no server call) and keeps it. */
    activateLicence(key: string): Promise<LicenceStatus>
    removeLicence(): Promise<LicenceStatus>
    /** Shows the log folder in Finder, for attaching to a bug report. */
    revealLogs(): Promise<void>
    /** Where this copy was built from and any install in progress (Settings › About › Install). */
    installStatus(): Promise<InstallStatus>
    /**
     * Builds the checkout this copy came from with scripts/install-scop.mjs and installs it: checks, build, then Scop
     * restarts once running agents finish (at once with `now`; they resume after the restart either way).
     */
    installBuild(options?: { now?: boolean }): Promise<InstallStatus>
    /** Stops an install before anything is replaced. */
    cancelInstall(): Promise<InstallStatus>
    /** Stops waiting for agents (or for the restart notice): Scop restarts now. */
    hurryInstall(): Promise<InstallStatus>
    /** Opens install.log, which has the whole run: checks, build and the restart. */
    showInstallLog(): Promise<void>
    onInstall(listener: (status: InstallStatus) => void): () => void
  }

  /** How much is left of the Claude and Codex plan limits, and when each window resets (see shared/limits.ts). */
  limits: {
    read(): Promise<UsageLimits>
    /** Reads again the providers whose numbers are over a minute old; all of them with `force`. */
    refresh(force?: boolean): Promise<UsageLimits>
    onChange(listener: (limits: UsageLimits) => void): () => void
  }

  links: {
    /** Fetches a Linear issue or Slack thread into the project's attachment store. Fails with "not-connected:<service>" without a token. */
    resolve(url: string, projectId: ID): Promise<LinkPreview>
    status(): Promise<IntegrationsStatus>
    /** Checks the token with the service, then stores it. */
    connect(service: LinkService, token: string): Promise<IntegrationsStatus>
    disconnect(service: LinkService): Promise<IntegrationsStatus>
  }

  /**
   * Connectors: MCP servers handed to every task agent and, where they only read and file
   * things, to the Delegate. Tokens stay in main; the UI sees what's on and whether it starts.
   */
  connectors: {
    status(): Promise<ConnectorsStatus>
    /** Turns a catalog connector on with its field values, then starts it once to count its tools. */
    turnOn(id: string, values: Record<string, string>): Promise<ConnectorsStatus>
    /** Opens the service's sign-in page and resolves once the user signed in (or again, for one that ran out). `region` for services with several. */
    signIn(id: string, values: { region?: string }): Promise<ConnectorsStatus>
    /** Stops waiting for a sign-in page the user closed: that signIn resolves with nothing changed. */
    cancelSignIn(id: string): Promise<void>
    /** Which projects' runs get a connector. */
    setProjects(id: string, projects: ConnectorProjects): Promise<ConnectorsStatus>
    /** Reads the account's claude.ai connectors again (in the background: status says `checking`). */
    refreshClaudeAi(): Promise<ConnectorsStatus>
    /** Which projects' runs get a claude.ai connector, by its claude.ai name. */
    setClaudeAiProjects(name: string, projects: ConnectorProjects): Promise<ConnectorsStatus>
    /** Adds the user's own server (a command or a URL) and turns it on, signing in first when the URL asks for it. */
    add(input: CustomConnectorInput): Promise<ConnectorsStatus>
    /** Turns a connector off and forgets its tokens. A custom server is removed. */
    turnOff(id: string): Promise<ConnectorsStatus>
    /** Starts the server again and records how it went. */
    check(id: string): Promise<ConnectorsStatus>
  }

  /**
   * One-click fixes (src/shared/fixes.ts): what Scop does instead of telling the user to run a
   * command. The button under a message that needs the user calls run.
   */
  fixes: {
    /** Signs in, installs or opens the page; resolves when it's done, or when the page is open for the user to finish. */
    run(fix: Fix): Promise<FixResult>
    /** Something to read while a fix runs, such as the one-time code GitHub asks for. */
    onProgress(listener: (progress: FixProgress) => void): () => void
  }

  /**
   * Disk space (see shared/cleanup.ts): how much is free, and a clean-up of Scop's leftovers when it
   * runs low. Nothing is removed but what the user ticked, each item checked again first.
   */
  disk: {
    space(): Promise<SpaceReport>
    /** Looks for what can go: finished tasks' worktrees, build output, the previous Scop build, caches. Takes a few seconds. */
    scan(): Promise<CleanupProposal>
    /** Removes these items of the last scan (by id), skipping any that are no longer safe. */
    clean(ids: string[]): Promise<CleanupResult>
    /** Space ran low (checked every few minutes, and when an agent fails on a full disk). */
    onLow(listener: (report: SpaceReport) => void): () => void
  }

  files: {
    pickFolder(): Promise<string | undefined>
    /** Asks for one image (a project's picture, see shared/project-image.ts) and reads it; undefined when cancelled. */
    pickImage(): Promise<{ name: string; mime: string; data: ArrayBuffer } | undefined>
    /** The filesystem path of a file or folder dragged in from Finder, when the platform exposes it. */
    pathForFile(file: File): string | undefined
    /** What's in a folder that matters for opening it as a project; undefined when it isn't a folder. */
    inspectFolder(path: string): Promise<FolderInfo | undefined>
    /** A folder opened from outside the window: File › Open Recent, a folder dropped on the Dock icon, `open -a Scop <folder>`. */
    onOpenFolder(listener: (path: string) => void): () => void
    /** Copies a dropped/picked file into the project's attachment store. */
    attach(projectId: ID, file: { name: string; mime: string; data: ArrayBuffer }): Promise<Attachment>
    reveal(path: string): Promise<void>
    /** Asks where to save a copy of an attachment (scop-file:// URL), named `name`; false when cancelled. */
    saveCopy(url: string, name: string): Promise<boolean>
    /** Puts an attachment on the clipboard as a file, so it pastes into Finder, Mail or Slack. */
    copyFile(url: string): Promise<void>
  }
}

export interface AgentRunRequest {
  task: Task
  /** The prompt for this turn: the task brief on start, the user's message on follow-up. */
  prompt: string
  /**
   * Notes of the linked mind maps. The agent gets an index of them (path, title,
   * description) and opens the ones it needs, so Scop can show which it read.
   * `root` is the map's folder on disk; notes of maps without one are written to
   * a folder for the run.
   */
  context: { map: string; mapId?: ID; root?: string; files: MapFile[] }[]
  cwd?: string
  /** The project's codebase. A worktree (cwd) mirrors it, so notes under it are matched in both. */
  repo?: string
  attachments?: Attachment[]
  /** The board's columns in order, so the agent knows its checkpoints and main can route it through them. */
  columns?: Status[]
  /**
   * A turn of the review conversation: the user is reviewing the task and wrote
   * to the agent there. The agent answers, or makes the change asked for, and
   * the card stays in Review instead of moving to Working; the diff and brief
   * update in place.
   */
  inReview?: boolean
  /**
   * The project skips review (ApproveSetting.skipReview): what the agent is told about it, in
   * its prompt. Reporting the work finished then needs no review brief, and Scop finishes the task.
   */
  skipReview?: string
}

/** An agent run cut off by Scop quitting; the next launch resumes its task. */
export interface InterruptedRun {
  taskId: ID
  runId: string
  provider: AgentProvider
  /** The CLI session to continue; absent when the run quit before the CLI reported one. */
  sessionId?: string
  startedAt: string
  /** The CLI process, so a resume can end it if it outlived Scop. */
  pid?: number
}

/** A task to resume; `sessionId` and `provider` come along when the run was recorded. */
export type ResumableTask = Pick<InterruptedRun, 'taskId'> & Partial<InterruptedRun>

export interface FolderInfo {
  path: string
  /** The folder's own name, e.g. "opal-ios". */
  name: string
  isRepo: boolean
  /** Has .claude/skills, .agents/skills, CLAUDE.md or AGENTS.md: worth offering as a skills map. */
  hasSkills: boolean
}

export type PermissionAnswer = { decision: 'allow' | 'always' } | { decision: 'deny'; message?: string }

export interface AgentCheck {
  /** Claude Code was found and is signed in, so agents can run. */
  ready: boolean
  version?: string
  /** Human-readable reason when not usable. */
  problem?: string
  /** What would fix it from inside Scop: install the CLI (Scop's own Claude Code, or Codex), or sign in on Anthropic's or ChatGPT's page. */
  action?: 'install' | 'signIn'
  /** Running Scop's own copy, which Scop updates. */
  managed?: boolean
  /** A newer Claude Code version Scop can update its copy to. */
  update?: string
}

export interface SimulatorDevice {
  udid: string
  name: string
  runtime: string
  state: 'Booted' | 'Shutdown' | string
}

/**
 * Events streamed from an agent run. The renderer folds them into the task:
 * entries append to (or update) the thread, `patch` updates the agent state and
 * `status` moves the card between columns by category.
 */
/** Categories a run can move its task to. "backlog" hands it back unstarted; "todo" is the retired name for that. */
export type TicketCategory = 'backlog' | 'active' | 'input' | 'review' | 'done' | 'todo'

export type AgentEvent =
  | { type: 'entry'; taskId: ID; runId: string; entry: ThreadEntry }
  | { type: 'entry-update'; taskId: ID; runId: string; entryId: ID; patch: Partial<ThreadEntry> }
  | { type: 'agent'; taskId: ID; runId: string; patch: Partial<AgentState> }
  /** `statusId` names the exact column when main chose it (a checkpoint); otherwise the board picks one of the category. */
  | { type: 'status'; taskId: ID; runId: string; category: TicketCategory; statusId?: ID }
  /** Files the agent opened since the last such event; merged into Task.reads. */
  | { type: 'reads'; taskId: ID; runId: string; reads: ContextRead[] }
  /** The agent wrote (or rewrote) the task's review brief. */
  | { type: 'brief'; taskId: ID; runId: string; brief: ReviewBrief }
  /** The agent annotated the diff; merged into the task's guide (see diff-guide.ts). */
  | { type: 'guide'; taskId: ID; runId: string; guide: DiffGuide }
  /** The agent added (or replaced, by title) a review material. */
  | { type: 'material'; taskId: ID; runId: string; material: ReviewMaterial }

/* ───────── Delegate ───────── */

export interface DelegateRequest {
  /** Chosen by the UI; every event of the turn carries it. */
  turnId: string
  text: string
  attachments?: Attachment[]
  /** Linear issues and Slack threads the user linked, already fetched; their files are among `attachments`. */
  links?: DelegateLink[]
  /** The boards the Delegate can file work on. */
  projects: DelegateProject[]
  /**
   * The project whose Delegate this is: the conversation, session and folder the turn runs in,
   * and the default home for new tasks. Naming another project still files there.
   */
  projectId: ID
  /** Recent conversation, oldest first, to restore context when the session is new. */
  history: { author: 'user' | 'delegate'; text: string; /** Said by another project's Delegate: its project's name. */ from?: string; /** Said by one of this project's tasks' agents: its key. */ task?: string }[]
  /** What the user is looking at ("board", "task SCP-12", "settings"), so "this" can be resolved. */
  viewing?: string
  /** How many questions and reviews wait on the user. */
  waiting?: { permissions?: number; questions: number; reviews: number }
  /**
   * What tasks did since the Delegate last spoke. With no `text`, Scop woke the Delegate for
   * these alone, and it tells the user in a line or two.
   */
  updates?: TaskUpdate[]
  /** Set while the user is still getting started: where they are, so the Delegate leads them to the next step. */
  setup?: SetupContext
  /**
   * Another project's Delegate messaged this one (src/shared/delegate-peers.ts): the turn answers
   * it, with no message from the user. It runs with fewer tools and at a modest effort.
   */
  peer?: PeerMessage
  /**
   * One of this project's tasks' agents messaged its Delegate (src/shared/delegate-tasks.ts): the turn
   * answers it, with no message from the user, under the same rules as answering another Delegate.
   */
  task?: TaskMessage
}

export interface DelegateLink {
  service: LinkService
  url: string
  title: string
  /** Names of the link's files in `attachments`: the markdown first, then images. */
  files: string[]
  /** The markdown, inlined in the prompt so the Delegate needn't open the file. */
  text: string
}

export interface DelegateProject {
  id: ID
  key: string
  name: string
  /** The project's codebase folder: where the Delegate does small jobs inline. */
  repoPath?: string
  statuses: { name: string; category: StatusCategory; instructions?: string }[]
  labels: string[]
  maps: string[]
  /** Of `maps`, the ones that mirror a codebase's skills (CLAUDE.md, AGENTS.md, .claude/skills). */
  skillsMaps?: string[]
}

/** What the Delegate asks the UI to do: see delegate-tools.ts. */
export type { DelegateToolCall } from './delegate-tools'

export interface DelegateToolResult {
  ok: boolean
  /** Shown to the Delegate as the tool result. */
  text: string
  /** The task the call created or acted on, shown as a ticket card in the reply. */
  taskId?: ID
  /** Answering a task's message: the tasks the reply filed or acted on, shown on the task's thread too. */
  taskRefs?: ID[]
}

/** An event of one turn, with the project whose conversation the turn belongs to. */
interface TurnEvent {
  turnId: string
  projectId: ID
}

export type DelegateEvent =
  | (TurnEvent & { type: 'text'; text: string })
  /** The live one-liner while the Delegate works ("Creating “Fix the crash”"); undefined clears it. */
  | (TurnEvent & { type: 'activity'; activity?: string })
  | (TurnEvent & { type: 'tool-call'; callId: string; call: DelegateToolCall })
  /** `fix`: the error is one Scop can fix in one click (Claude Code isn't signed in). */
  | (TurnEvent & { type: 'done'; error?: string; fix?: Fix })
  /**
   * A task's agent messaged its project's Delegate (scop_message_delegate): the UI wakes the Delegate
   * with it and returns the reply with `respond`, carrying the tasks it filed in `taskRefs`.
   */
  | { type: 'task-message'; projectId: ID; callId: string; message: TaskMessage }
  /** The user clicked the Delegate's notification: open that project's Delegate. */
  | { type: 'reveal'; projectId?: ID }

/* ───────── Voice ───────── */

export type VoiceStart = { ok: true; session: number } | { ok: false; problem: string }

/**
 * A `partial` is the whole utterance heard so far and replaces the previous one;
 * a `final` settles it, and later partials start a new utterance after it.
 */
export type VoiceEvent =
  | { type: 'partial'; session: number; text: string }
  | { type: 'final'; session: number; text: string }
  | { type: 'error'; session: number; message: string }
  | { type: 'end'; session: number }
  /** How loud the microphone is right now, 0…1, a few dozen times a second. */
  | { type: 'level'; session: number; level: number }

/* ───────── Stage ───────── */

export type StageSurface = 'browser' | 'simulator' | 'mac'

/** Who is driving a task's Stage. */
export type StageController = 'agent' | 'user'

export interface StageState {
  taskId: ID
  controller: StageController
  /** Present once the task's agent (or the user) opened a page. */
  browser?: { url: string; title: string; viewport: StageSize }
  /** Present when watching a simulator. `input` says how taps reach it (AXe or idb), or null when it can't. */
  simulator?: { udid: string; input: 'axe' | 'idb' | null }
  /** The Mac window the agent drives, once it opened one, and whether macOS lets Scop Window Control see and drive it. */
  mac?: { window?: StageMacWindow; access?: StageMacAccess }
}

/** A window of another app on this Mac, attached to a task's Stage. `size` is in points. */
export interface StageMacWindow {
  id: number
  app: string
  title: string
  size: StageSize
}

/** The macOS permissions Scop Window Control holds: Accessibility to act, Screen Recording to see. */
export interface StageMacAccess {
  accessibility: boolean
  screenRecording: boolean
}

export interface StageSize {
  width: number
  height: number
}

/**
 * Something the agent (or the user) did on the Stage, drawn as a marker. x/y are
 * in the surface's own space: CSS pixels of the page viewport, simulator points,
 * or points of the Mac window.
 */
export interface StageAction {
  id: string
  /** `press` is a long press (a tap held for `duration`). */
  kind: 'click' | 'tap' | 'press' | 'type' | 'paste' | 'key' | 'scroll' | 'swipe' | 'drag' | 'navigate' | 'screenshot'
  by: StageController
  x?: number
  y?: number
  /** End point of a swipe or drag. */
  toX?: number
  toY?: number
  /** How long a long press or a swipe took, in ms. */
  duration?: number
  /** What was typed or pressed, or the URL opened. */
  label?: string
  /** Epoch ms. */
  at: number
}

export type StageEvent =
  /** A JPEG frame (base64) of the surface; `size` is its coordinate space, which may differ from the image's pixels. */
  | { type: 'frame'; taskId: ID; surface: StageSurface; data: string; size: StageSize }
  | { type: 'action'; taskId: ID; surface: StageSurface; action: StageAction }
  | { type: 'state'; state: StageState }
  /** Watching failed or stopped working (no simulator booted, Xcode missing…). */
  | { type: 'problem'; taskId: ID; surface: StageSurface; message: string }

/** The user's input on a surface while they have control. */
export type StageInput =
  | { type: 'click'; x: number; y: number }
  | { type: 'scroll'; x: number; y: number; dx: number; dy: number }
  | { type: 'key'; key: string; code?: string; text?: string; modifiers?: number }
  | { type: 'text'; text: string }

import type { Eval } from './evals'
import type { DiffGuide } from './diff-guide'
import type { ReviewBrief } from './review-brief'
import type { ReviewMaterial } from './review-materials'
import type { ApproveSetting } from './approval'
import type { PrComment, PrReviewMode, TaskPullRequest } from './pull-requests'
import type { TaskOrigin } from './sessions'
import type { DelegateUpdateMode } from './delegate-updates'
import type { AccountRef, ClaudeAccount } from './accounts'
import type { WorktreeSetup } from './worktree-setup'
import type { QueuedMessage } from './queue'
import type { Fix } from './fixes'
import type { AnyEffort, Effort } from './effort'
import type { LocalModelSettings } from './local-models'
import type { AddOns, CompactSetting } from './lean-runs'
import type { Snippet } from './snippets'

/**
 * Scop's data model. Shared by the Electron main process, the preload bridge and
 * the renderer, and designed to travel over the wire to remote clients (phone)
 * unchanged: everything here is plain JSON.
 */

export type ID = string
export type ISODate = string

/* ───────────────────────── Projects ───────────────────────── */

export interface Project {
  id: ID
  /** Short prefix for task identifiers, e.g. "SCP" gives SCP-12. */
  key: string
  name: string
  /** Token name from the design system palette, e.g. "mono". */
  color: AccentName
  /** The project's own picture, a small square data URL (see shared/project-image.ts). Unset: its letters on its colour. */
  image?: string
  /** Optional codebase this project works on. Agents run here and skills are read from here. */
  repoPath?: string
  /** The codebase whose skills map the user deleted, so Scop doesn't bring it back on its own. */
  skillsMapRemoved?: string
  /** Process columns (see shared/process.ts) the user turned down, by name, so they aren't offered again. */
  dismissedColumns?: string[]
  /** What approving a task in Review does here (see shared/approval.ts). Unset: mark its PR ready for review. */
  onApprove?: ApproveSetting
  /** The Claude account this project's tasks run on; unset follows the active account (see shared/accounts.ts). */
  accountId?: ID
  /** Shell command run in each new task worktree before its agent starts (see shared/worktree-setup.ts). */
  worktreeSetup?: string
  /** Messages for its Delegate sent while it was busy, waiting for its turn to end (see shared/queue.ts). */
  delegateQueue?: QueuedMessage[]
  /** Which of the user's Claude Code add-ons (claude.ai connectors, plugins, claude.ai skills) its tasks load. Absent: only the codebase's. */
  addOns?: AddOns
  /** How its board shows tasks: kanban columns (unset) or a list grouped by status. */
  taskLayout?: TaskLayout
  /** Status groups folded shut in the list view. */
  collapsedGroups?: ID[]
  statuses: Status[]
  labels: Label[]
  maps: MindMap[]
  /** Comparisons of two setups of its maps and skills on the same tests (shared/evals.ts). */
  evals?: Eval[]
  taskCounter: number
  createdAt: ISODate
}

export type TaskLayout = 'board' | 'list'

/** Monochrome first; the few hues left are warm and only mark status or labels. No cool (bluish) hues. */
export const ACCENTS = ['mono', 'gray', 'green', 'yellow', 'orange', 'red', 'pink'] as const
export type AccentName = (typeof ACCENTS)[number]

/* ───────────────────────── Board ───────────────────────── */

/**
 * Status categories drive behaviour (the agent moves tasks between categories),
 * while the statuses themselves are user-defined and freely renamed or reordered.
 * The default board sorts them by whose move it is: "backlog" (Inbox, not started),
 * "active" (Working, the agent's move), "input" (Needs you: the agent asked a
 * question), "review" (yours again), "done" and "canceled".
 * "todo" is retired from the defaults but kept for boards that still use it.
 */
export type StatusCategory = 'backlog' | 'todo' | 'active' | 'input' | 'review' | 'done' | 'canceled'

export interface Status {
  id: ID
  name: string
  category: StatusCategory
  color: AccentName
  /**
   * What an agent must do for a task to pass this column, in the user's words.
   * On an agent column this makes it a checkpoint (see shared/columns.ts).
   */
  instructions?: string
}

export interface Label {
  id: ID
  name: string
  color: AccentName
}

/** 0 none, 1 urgent, 2 high, 3 medium, 4 low (Linear's ordering). */
export type Priority = 0 | 1 | 2 | 3 | 4

/** What kind of work the task is, which picks the agent's tools and defaults. */
export type TaskKind = 'code' | 'ios' | 'computer' | 'research'

export interface Task {
  id: ID
  projectId: ID
  number: number
  title: string
  /** Markdown. */
  description: string
  statusId: ID
  priority: Priority
  labelIds: ID[]
  kind: TaskKind
  attachments: Attachment[]
  /** Mind maps given to the agent as context. */
  mapIds: ID[]
  workspace: TaskWorkspace
  agent: AgentState
  thread: ThreadEntry[]
  /** Files and notes the task's agents opened, newest last (capped). See ContextRead. */
  reads?: ContextRead[]
  /** Your line comments on the task's diff (the Review screen). */
  review?: TaskReview
  /** The model its agent runs on, when it isn't the one in Settings (see shared/models.ts). */
  model?: string
  /** The Claude account its agent runs on, when you picked one for this task (see shared/accounts.ts). */
  accountId?: ID
  /** How hard its agent thinks, when it isn't the effort in Settings (see shared/effort.ts; Codex's levels in shared/codex-effort.ts). */
  effort?: AnyEffort
  /** The task's pull request once it has one; Scop watches it for reviewers' comments (see shared/pull-requests.ts). */
  pr?: TaskPullRequest
  /** Set when the task was imported from a Claude Code or Codex session, which it continues. */
  origin?: TaskOrigin
  /** Tasks whose work this one builds on: it waits until each is merged (see shared/blockers.ts). */
  blockedBy?: ID[]
  /** Messages sent while its agent was busy, waiting for its turn to end (see shared/queue.ts). */
  queue?: QueuedMessage[]
  /** Held instead of started: Scop starts its agent once the last of `blockedBy` is merged. */
  startWhenUnblocked?: true
  /** Fractional index for manual ordering within a column. */
  rank: number
  createdAt: ISODate
  updatedAt: ISODate
}

export interface TaskWorkspace {
  /** Directory the agent runs in. Defaults to the project's repoPath. */
  cwd?: string
  /** When set, the agent works in an isolated git worktree on its own branch. `setup`: how the project's setup command went there. */
  worktree?: { path: string; branch: string; base: string; setup?: WorktreeSetup }
  /** iOS tasks: the simulator the agent drives and screenshots. */
  simulator?: { udid: string; name: string }
}

/**
 * What task agents may do without asking, as in Claude: "ask" brings every gated action to you
 * (Allow / Deny on the card), "auto" lets routine work through and asks only about risky steps,
 * "full" never asks.
 */
export const PERMISSION_MODES = ['ask', 'auto', 'full'] as const
export type PermissionMode = (typeof PERMISSION_MODES)[number]

/** Settings saved by older builds used Claude Code's own mode names. */
export function normalizePermissionMode(value: unknown): PermissionMode {
  if (value === 'ask' || value === 'auto' || value === 'full') return value
  if (value === 'bypassPermissions') return 'full'
  if (value === 'default' || value === 'manual') return 'ask'
  return 'auto'
}

/** An action the agent is waiting for you to allow (a command, an edit outside its folder…). */
export interface PermissionRequest {
  id: ID
  /** Claude Code's tool name: Bash, Edit, WebFetch… */
  tool: string
  /** One line for the card: the command, or the file. */
  summary: string
  /** The answers, in order, so a number key, a chip and the Delegate all mean the same thing. */
  options?: PermissionOption[]
  /** Why this one is risky, when it is; a risky request is never covered by a standing rule. */
  risk?: string
  /** More requests from the same task waiting behind this one. */
  queued?: number
}

export interface PermissionOption {
  label: string
  decision: 'allow' | 'always' | 'deny'
}

export type AgentRunState = 'idle' | 'queued' | 'running' | 'waiting' | 'done' | 'error' | 'stopped'

/** Where a working agent is in its task. Shown inside the card instead of as columns. */
export const AGENT_PHASES = ['plan', 'build', 'verify'] as const
export type AgentPhase = (typeof AGENT_PHASES)[number]

export interface AgentState {
  state: AgentRunState
  /** The agent CLI's session id (Claude Code session or Codex thread), used to resume on follow-ups. */
  sessionId?: string
  /** Which provider the session belongs to; a session only resumes with the same one. */
  provider?: AgentProvider
  /** The model the latest run went on, so the card can say when that was a local one. */
  model?: string
  runId?: string
  startedAt?: ISODate
  finishedAt?: ISODate
  /** Live one-line activity shown on cards ("Editing ContentView.swift"). */
  activity?: string
  /** The phase the agent reported with scop_update_status; when absent the UI derives it from the thread. */
  phase?: AgentPhase
  /** Set while the agent waits for you to allow an action; answered like a question. */
  permission?: PermissionRequest
  costUsd?: number
  /** The Claude account the current (or last) run used. A later run stays on it unless you pick another. */
  account?: AccountRef
}

export interface Attachment {
  id: ID
  name: string
  mime: string
  size: number
  /** file:// path in Electron, data: URL in the browser, https: from a remote server. */
  url: string
  /** Screenshots are rendered inline in the thread. */
  kind: 'file' | 'image' | 'screenshot'
  createdAt: ISODate
}

/** Your review of a task's changes: comments on lines of its diff, sent to the agent in one batch. */
export interface TaskReview {
  comments: ReviewComment[]
  /** The last comment number used: comments are C1, C2… on a task, so the agent can answer each by number. */
  counter: number
  /** The agent's page about the change, shown before the diff (see review-brief.ts). */
  brief?: ReviewBrief
  /** The agent's notes on the diff: what each file does and the lines worth explaining (see diff-guide.ts). */
  guide?: DiffGuide
  /** What the agent put in front of you besides its own diff: a diff of one PR of a stack, a file, a link (see review-materials.ts). */
  materials?: ReviewMaterial[]
}

/**
 * A comment on a line or range of a task's diff. It is anchored to the lines'
 * text as well as their numbers, so it follows the code when edits move it.
 */
export interface ReviewComment {
  id: ID
  /** Its number on the task (C3), which the agent quotes when it answers. */
  ref: number
  path: string
  /** The diff side the lines are on: "new" for added and unchanged lines, "old" for deleted ones. */
  side: 'old' | 'new'
  startLine: number
  endLine: number
  /** The commented lines as they read when you wrote the comment. */
  anchor: string[]
  text: string
  /**
   * pending: not sent yet. sent: the agent has it. addressed: the agent changed
   * those lines since, for you to check and resolve. resolved: closed.
   */
  state: 'pending' | 'sent' | 'addressed' | 'resolved'
  createdAt: ISODate
  /** When it last went to the agent. */
  sentAt?: ISODate
  /**
   * Sent on its own the moment it was written (a question about the lines, or a change asked for there), not in a
   * batch: the agent's reply to that message is its answer, shown under the lines.
   */
  asked?: boolean
  /** The diff material it was written on (one PR of a stack), when it isn't on the task's own diff. */
  material?: ID
}

/**
 * A file an agent opened while working on a task: with Read, Grep or a skill in
 * Claude Code, or a cat/sed/rg command in Codex. `note` is set when the file is
 * a note of one of the task's linked maps.
 */
export interface ContextRead {
  /** Absolute path, or "skill:<name>" for a Claude Code skill loaded by name. */
  path: string
  note?: { mapId: ID; path: string }
  /** When it was last read. */
  at: ISODate
}

/** One find-and-replace in a note, as an agent proposes it. `find` must occur exactly once. */
export interface NoteEdit {
  find: string
  replace: string
}

/* ───────────────────────── Thread ───────────────────────── */

/** The agent that wrote an entry: the main agent, or a subagent it spawned. */
export interface AgentRef {
  id: ID
  name: string
  /** Subagents point at the agent that spawned them. */
  parentId?: ID
  /** The model it runs on, when known: named when it starts, confirmed by its first reply. */
  model?: string
}

interface EntryBase {
  id: ID
  createdAt: ISODate
}

/** One answer an agent offers with its question. */
export interface QuestionOption {
  /** A few words, as the user would say it. */
  label: string
  /** One line on what picking it means. */
  description?: string
}

/** The answers an agent offers with a question, picked from a list instead of typed. */
export interface QuestionChoices {
  options: QuestionOption[]
  /** Several can apply: the user ticks any number, then confirms. */
  multiple?: boolean
}

/** Who acted on a task for you: yourself, or the Delegate on your word. */
export type Actor = 'user' | 'delegate'

export type ThreadEntry =
  /** `via`: the Delegate posted this for the user; the agent still reads it as the user's turn. `inReview`: written in the review conversation; the agent's reply belongs to that conversation, not to its report on the work. `snippet`: a bit of UI the agent drew with Scop's parts (see snippets.ts); its answer comes back as the user's next message. */
  | (EntryBase & { kind: 'message'; author: 'user' | 'agent'; via?: 'delegate'; agent?: AgentRef; text: string; attachments?: Attachment[]; inReview?: boolean; choices?: QuestionChoices; snippet?: Snippet })
  | (EntryBase & { kind: 'status'; from: ID; to: ID; by: 'user' | 'agent' | 'delegate' })
  | (EntryBase & { kind: 'tool'; agent: AgentRef; tool: string; summary: string; detail?: string; state: 'running' | 'done' | 'error' })
  | (EntryBase & { kind: 'subagent'; agent: AgentRef; task: string; state: 'running' | 'done' | 'error'; result?: string; finishedAt?: ISODate })
  | (EntryBase & { kind: 'screenshot'; agent?: AgentRef; attachment: Attachment; caption?: string; source: 'simulator' | 'app' | 'browser' | 'screen' })
  /** `fix`: what Scop can do about it in one click (sign in, install a tool, open a page), shown as a button instead of a command to run. */
  | (EntryBase & { kind: 'event'; text: string; tone?: 'neutral' | 'success' | 'warning' | 'danger'; fix?: Fix })
  | (EntryBase & NoteProposal & { kind: 'proposal'; agent?: AgentRef })
  /** A reviewer's comment on the task's pull request. */
  | (EntryBase & PrComment & { kind: 'pr-comment' })
  /**
   * The agent messaged its project's Delegate (scop_message_delegate, see delegate-tasks.ts) and,
   * once it answered, the reply and the tasks it filed or acted on.
   */
  | (EntryBase & { kind: 'delegate'; agent?: AgentRef; text: string; state: 'waiting' | 'answered' | 'failed'; reply?: string; error?: string; taskRefs?: ID[] })

export type ThreadEntryKind = ThreadEntry['kind']

/**
 * An agent's proposed change to a note of a linked map (or a new note), which the
 * user accepts with one key. `before` and `after` are the whole note when it was
 * proposed; `edits`, when given, are re-applied on accept if the note changed since.
 */
export interface NoteProposal {
  mapId: ID
  /** The map's name when proposed, for display if the map is gone. */
  mapName: string
  path: string
  /** Empty for a new note. */
  before: string
  after: string
  edits?: NoteEdit[]
  /** Why the agent thinks this is worth keeping. */
  reason: string
  state: 'pending' | 'accepted' | 'dismissed'
}

/* ───────────────────────── Mind maps ───────────────────────── */

/**
 * A mind map is a folder of markdown files linked with [[wiki links]].
 * "notes" maps are owned by Scop; "skills" maps mirror a codebase's skill files
 * (.claude/skills, .agents/skills, CLAUDE.md, AGENTS.md) and are edited in place.
 */
export interface MindMap {
  id: ID
  name: string
  kind: 'notes' | 'skills'
  /** For skills maps: the codebase root. For notes maps in Electron: the vault directory. */
  rootPath?: string
  createdAt: ISODate
}

export interface MapFile {
  /** Path relative to the map root, using "/" separators, e.g. "swiftui/navigation.md". */
  path: string
  content: string
  updatedAt?: ISODate
}

/* ───────────────────────── Servers ───────────────────────── */

/**
 * A machine that runs agents. The desktop app is always one; more Macs (a Mac mini
 * in a closet) and a phone client connect to each other over the Scop protocol.
 */
export interface Device {
  id: ID
  name: string
  kind: 'mac' | 'phone' | 'linux'
  /** ws:// or https:// endpoint; absent for this machine. */
  url?: string
  isLocal: boolean
  status: 'online' | 'offline' | 'pairing'
  lastSeen?: ISODate
}

/* ───────────────────────── Delegate ───────────────────────── */

/** New notes for a map that the Delegate proposes before writing them: a new branch hanging off one note. */
export interface BranchProposal {
  mapId: ID
  /** The note the branch hangs off, by path; the new notes get linked from it. */
  from?: string
  notes: { path: string; title: string }[]
}

/**
 * One message in the conversation with the Delegate: the central agent you talk
 * to, which turns what you say into tasks on the boards and brings their agents'
 * questions back to you.
 */
export interface DelegateMessage {
  id: ID
  /**
   * The project whose Delegate conversation it is in. Absent only in messages saved before each
   * project had its own Delegate, or by an older build; they get one on load (state/delegates.ts).
   */
  projectId?: ID
  author: 'user' | 'delegate'
  /** Markdown. */
  text: string
  attachments?: Attachment[]
  /** Tasks the Delegate created or acted on in this reply, shown as inline ticket cards. */
  taskRefs?: ID[]
  /** Set when the message relays a task agent's question: the task and its question entry. */
  question?: { taskId: ID; entryId: ID }
  /** What the Delegate changed in this reply (settings, projects, tasks…), or asks you to confirm. */
  changes?: DelegateChange[]
  /** A question the Delegate asks you with answers to pick from; your next message answers it. */
  ask?: { question: string } & QuestionChoices
  /** A bit of UI the Delegate drew with Scop's parts (see snippets.ts); pressing its button sends your answer as your next message. */
  snippet?: Snippet
  /** New notes the Delegate proposes for a map, asked with `snippet`; the map's graph shows them as ghosts until you answer (proposals.ts). */
  proposal?: BranchProposal
  /** How the turn went, folded into one line above the reply ("Worked for 12 s · read 6 notes") that opens to its steps (features/delegate/work.ts). */
  work?: DelegateWork
  /** The Delegate said this on its own, to tell you what tasks did. */
  update?: true
  /** The reply couldn't be finished for a reason Scop can fix in one click (Claude Code isn't signed in): its button. */
  fix?: Fix
  /**
   * Sent by another project's Delegate (that project's id), not by you or this Delegate. Its
   * author is 'delegate', so an older build shows it as the Delegate's rather than as yours.
   */
  from?: ID
  /** Sent by the agent of one of this project's tasks (that task's id), asking the Delegate. Its author is 'delegate', like `from`. */
  fromTask?: ID
  /** Messages this Delegate sent other projects' Delegates in this reply, and their answers. */
  exchanges?: DelegateExchange[]
  createdAt: ISODate
}

/** One message from this project's Delegate to another project's, shown under the reply that sent it. */
export interface DelegateExchange {
  id: ID
  /** The project whose Delegate it went to. */
  projectId: ID
  /** What was sent. */
  text: string
  /** Its answer, once it came: trimmed, and cut to fit like the copy the sender got. */
  reply?: string
  state: 'waiting' | 'answered' | 'failed'
  /** Why there is no answer. */
  error?: string
}

/**
 * One change the Delegate made, shown as a compact row under its reply. A
 * destructive change starts "pending" and only applies once you confirm it.
 * Undo and confirm actions live in memory, so after a reload a row is history.
 */
export interface DelegateChange {
  id: ID
  /** "Theme: Dark → Light", "Deleted project Mobile app". */
  summary: string
  state: 'applied' | 'undone' | 'pending' | 'cancelled'
  /** Destructive or hard to undo: the confirm button reads as a warning. */
  danger?: boolean
  /** The note it changed: the row opens it. */
  open?: { mapId: ID; path: string }
}

/** What a Delegate turn did on its way to the reply. */
export interface DelegateWork {
  ms: number
  /** Its steps as they showed live ("Reading index.md"), in order. */
  steps: string[]
  /** Notes it read and searches it ran. */
  reads: number
  searches: number
}

/** A finished conversation with a project's Delegate, kept when you start a new one. */
export interface DelegateConversation {
  id: ID
  /** The project whose Delegate it was. Absent only in workspaces saved before each project had its own (split on load). */
  projectId?: ID
  messages: DelegateMessage[]
  /** When it was put away. */
  endedAt: ISODate
}

/* ───────────────────────── Persistence ───────────────────────── */

export interface Workspace {
  version: 1
  projects: Project[]
  tasks: Task[]
  devices: Device[]
  /** Map files for notes maps, used when there is no filesystem (web). */
  mapFiles: Record<ID, MapFile[]>
  /**
   * Every project's current conversation with its Delegate, oldest first, each message tagged with
   * its project. One list rather than one per project, so an older build reading it keeps every message.
   */
  delegate: DelegateMessage[]
  /** Earlier conversations, newest first, each with its project. Absent in workspaces saved before history existed. */
  delegateHistory?: DelegateConversation[]
  settings: Settings
}

export type AgentProvider = 'claude' | 'codex'

export type DelegatePlacement = 'floating' | 'docked'
/** How you switch projects: tiles down the window's left edge, like Slack's workspaces, or a menu at the top of the sidebar. */

export interface Settings {
  theme: 'dark' | 'light' | 'system'
  /** User overrides for shortcut bindings, keyed by command id. */
  keybindings: Record<string, string>
  /** Which agent runs tasks: Claude Code (default) or OpenAI's Codex CLI. */
  provider?: AgentProvider
  /** Claude accounts beside Main (Claude Code's own sign-in), and Main's name if renamed (see shared/accounts.ts). */
  accounts?: ClaudeAccount[]
  /** The account new work runs on when its project doesn't name one; unset is Main. */
  activeAccountId?: ID
  /** Model for Codex runs; empty uses Codex's own default. */
  codexModel?: string
  /** Permission mode passed to Claude Code for agent runs. */
  permissionMode: PermissionMode
  model?: string
  /** Model the Delegate runs on; empty uses `model`. */
  delegateModel?: string
  /** Effort for tasks and the Delegate unless they pick their own; empty is High (DEFAULT_EFFORT). */
  effort?: Effort
  /** Effort the Delegate runs at; empty uses `effort`. */
  delegateEffort?: Effort
  /** Effort for Codex tasks unless they pick their own; empty leaves it to Codex (config.toml, else the model's default). */
  codexEffort?: AnyEffort
  /** Model for Claude Code's Explore and general-purpose subagents in tasks; "inherit" keeps the task's. Absent: Sonnet 5.5 (see shared/lean-runs.ts). */
  subagentModel?: string
  /** Where local runtimes listen, when not their defaults (see shared/local-models.ts). */
  localModels?: LocalModelSettings
  /** Where task conversations compact, in tokens; "claude" leaves it to Claude Code. Absent: 250K. */
  compactAt?: CompactSetting
  /** What happens when reviewers comment on a task's pull request. Absent means "auto". */
  prReviewMode?: PrReviewMode
  /** Where the Delegate lives: a floating window at the bottom right (default) or a panel docked on the right of the window. */
  delegatePlacement?: DelegatePlacement
  /** Which tasks the Delegate tells you about on its own. Absent means "mine": the ones it filed or follows. */
  delegateUpdates?: DelegateUpdateMode
  /** The getting-started guide: hidden once dismissed; steps that can't be seen in the data are ticked here. */
  guide?: { dismissed?: boolean; done?: string[] }
}

/**
 * What Tanomu is for now. On 2026-12-01 Alex asked to "remove the kanban part for now and keep it simply as a nice
 * skills manager": the board, its tasks and task agents, their review and the Agents view are switched off, and Tanomu
 * opens on the mind maps (skills and knowledge, with the graph). Running agents goes with it, so what only serves them is
 * off too: the agent, connector and machine settings, the plan-usage ring and its notices, the demo workspace (a board).
 * The code stays, so turning this back on brings the board back as it was.
 */
export const BOARD_ENABLED = false

/**
 * The Delegate has its own switch. It went off with the board on 2026-12-01, then came back on 2026-12-04 (Alex: "why
 * did we remove the ai/delegate? i think it's great for managing skills"). With the board on it files and routes tasks;
 * with the board off it looks after the open project's mind maps and skills (DELEGATE_SCOPE).
 */
export const DELEGATE_ENABLED = true

/** What the Delegate works on: the board and its tasks, or, with no board, the mind maps and skills. */
export type DelegateScope = 'board' | 'maps'
export const delegateScopeOf = (board: boolean): DelegateScope => (board ? 'board' : 'maps')
export const DELEGATE_SCOPE: DelegateScope = delegateScopeOf(BOARD_ENABLED)

/** Which parts of Tanomu are on. Pure functions take them, so tests can try every combination. */
export interface Switches {
  board: boolean
  delegate: boolean
}
export const SWITCHES: Switches = { board: BOARD_ENABLED, delegate: DELEGATE_ENABLED }

const BOARD_COMMAND_PREFIXES = ['task.', 'agent.', 'queue.', 'review.', 'stage.', 'snippet.', 'proposal.', 'pr.', 'board.', 'list.', 'step.', 'delegate.', 'limits.', 'account.', 'connectors.', 'demo.']
const BOARD_COMMANDS = new Set([
  'go.board',
  'go.agents',
  'go.guide',
  'go.agentSettings',
  'go.accounts',
  'go.connectors',
  'go.localModels',
  'go.devices',
  'links.signInNotion',
  'project.sample',
  'dictation.toggle',
  'project.skipReview',
])

/**
 * What the Delegate brings with it when the board is off: its own commands (⌘J, ⌘⇧J, undo, news from other projects),
 * dictating into its message box, and the Claude accounts it runs on. Its model and effort sit in its message box.
 */
const DELEGATE_COMMANDS = new Set(['go.accounts', 'account.add', 'account.next', 'dictation.toggle'])

/** A command (src/renderer/src/app/commands.ts) that acts on the board, a task, its agent, the Delegate or how agents run. */
export const isBoardCommand = (id: string): boolean => BOARD_COMMANDS.has(id) || BOARD_COMMAND_PREFIXES.some((prefix) => id.startsWith(prefix))

/** A command the Delegate needs, so it stays while the Delegate is on even with the board off. */
export const isDelegateCommand = (id: string): boolean => id.startsWith('delegate.') || DELEGATE_COMMANDS.has(id)

/** Whether a command exists with these switches: board commands only with the board, the Delegate's with the Delegate. */
export const commandExists = (id: string, { board, delegate }: Switches): boolean => board || !isBoardCommand(id) || (delegate && isDelegateCommand(id))

/** Whether a command exists in this build. */
export const hasCommand = (id: string): boolean => commandExists(id, SWITCHES)

/** Settings pages that only serve the board and its agents: statuses, and how agents run (models, accounts, connectors, machines). */
export const BOARD_SETTINGS: ReadonlySet<string> = new Set(['statuses', 'agents', 'accounts', 'integrations', 'devices'])
/** Of those, the ones the Delegate needs: the Claude account it runs on. */
const DELEGATE_SETTINGS: ReadonlySet<string> = new Set(['accounts'])

/** Whether a settings page exists with these switches. */
export const settingsSectionExists = (section: string, { board, delegate }: Switches): boolean =>
  board || !BOARD_SETTINGS.has(section) || (delegate && DELEGATE_SETTINGS.has(section))

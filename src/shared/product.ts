/**
 * What Tanomu is for now. On 2026-12-01 Alex asked to "remove the kanban part for now and keep it simply as a nice
 * skills manager": the board, its tasks and task agents, their review, the Agents view and the Delegate (which exists
 * to create and route tasks) are switched off, and Tanomu opens on the mind maps (skills and knowledge, with the graph).
 * Running agents goes with it, so what only serves them is off too: the agent, account, connector and machine settings,
 * the plan-usage ring and its notices, the demo workspace (a board). The code stays, so turning this back on brings
 * the board back as it was.
 */
export const BOARD_ENABLED = false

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

/** A command (src/renderer/src/app/commands.ts) that acts on the board, a task, its agent, the Delegate or how agents run. */
export const isBoardCommand = (id: string): boolean => BOARD_COMMANDS.has(id) || BOARD_COMMAND_PREFIXES.some((prefix) => id.startsWith(prefix))

/** Whether a command exists in this build: board commands only while the board is on. */
export const hasCommand = (id: string): boolean => BOARD_ENABLED || !isBoardCommand(id)

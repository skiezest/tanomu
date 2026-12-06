import type { DelegateScope } from '@shared/product'
import type { ClaudePermissionMode } from '../agent/claude-cli'

/**
 * What the Delegate's own Claude Code session may do. The Delegate mostly
 * manages Scop through its MCP tools, but it also does tiny jobs inline ("what
 * does X do?", "bump the version"), so it gets a careful slice of Claude Code:
 *
 * - With a project folder: it runs in that folder in acceptEdits mode, so file
 *   edits inside it go through without a prompt while edits anywhere else need a
 *   permission nobody can grant in a headless run, and are refused. Shell access
 *   is limited to read-only git and search commands. Subagents and workflows are
 *   off (work that big is a ticket).
 * - Without one: read-only. No edits, no shell.
 * - Without the board (shared/product): it reads the folder and its history, and
 *   changes notes and skills only through its map tools, never with Edit or Write.
 *
 * The user's own permission mode for task agents never applies here, so turning
 * on bypassPermissions for tickets doesn't loosen the Delegate. Pure.
 */
export interface DelegateRunPolicy {
  permissionMode: ClaudePermissionMode
  disallowedTools: string[]
  /** Extra tools allowed without a prompt, besides Scop's own. */
  allowedTools: string[]
}

/**
 * Shell commands that only read: enough to answer "what changed?". Searching goes through
 * Claude Code's own Grep tool, since `rg --pre <program>` would run any program.
 */
export const READ_ONLY_COMMANDS = ['git status', 'git log', 'git diff', 'git show', 'ls']

/**
 * Workflow starts agents too, so it goes with Task and Agent; turned off, its ~1.5K-token definition also leaves every turn.
 * ListAgents and SendMessage talk to other Claude sessions, which the Delegate does through Scop (`scop_message_delegate`),
 * and ReportFindings belongs to Claude Code's code-review skill, which Delegate turns leave out (delegateRunSettings):
 * together another ~1.2K tokens on every call (SCP-87).
 */
const ALWAYS_OFF = ['Task', 'Agent', 'Workflow', 'NotebookEdit', 'ListAgents', 'SendMessage', 'ReportFindings']
const EDIT_TOOLS = ['Edit', 'MultiEdit', 'Write']

export function delegateRunPolicy(projectFolder: string | undefined, { peer = false, scope = 'board' }: { peer?: boolean; scope?: DelegateScope } = {}): DelegateRunPolicy {
  if (!projectFolder) {
    return { permissionMode: 'manual', disallowedTools: [...ALWAYS_OFF, ...EDIT_TOOLS, 'Bash'], allowedTools: [] }
  }
  const readOnly = READ_ONLY_COMMANDS.map((command) => `Bash(${command}:*)`)
  // A turn answering another project's Delegate reads the code and its history but never edits (src/shared/delegate-peers.ts).
  // Without the board, the Delegate reads code to check skills against it, and writes notes and skills only through its
  // map tools, so each change shows under its reply with Undo.
  if (peer || scope === 'maps') return { permissionMode: 'manual', disallowedTools: [...ALWAYS_OFF, ...EDIT_TOOLS], allowedTools: readOnly }
  return {
    permissionMode: 'acceptEdits',
    disallowedTools: ALWAYS_OFF,
    allowedTools: readOnly,
  }
}

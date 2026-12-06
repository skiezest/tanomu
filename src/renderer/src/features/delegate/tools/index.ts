import type { DelegateToolCall, DelegateToolResult } from '@shared/bridge'
import { toolRefusal } from '@shared/delegate-tools'
import { DELEGATE_SCOPE } from '@shared/product'
import { askUser, showSnippet } from './ask'
import { manageLabel, manageStatus } from './board'
import { followTasks } from './follow'
import { fail, type ToolContext } from './lookup'
import { manageMachine } from './machines'
import { manageMap } from './maps'
import { checkMapTool, readNoteTool, searchNotesTool } from './notes'
import { proposeBranch } from './proposals'
import { runCommand, show } from './navigation'
import { manageProject } from './projects'
import { updateSettings } from './settings'
import { importSessions } from './sessions'
import { getState } from './state'
import { createTask, taskAction, updateTask } from './tasks'

export { provideCommands, type PaletteCommand } from './navigation'

/**
 * Carries out the Delegate's tool calls on the workspace. Every change it makes
 * shows as a row under the reply (with Undo where that's cheap); destructive
 * ones wait for the user to confirm. `ctx` names the turn, the project whose
 * conversation it is in, and the files attached to the message being handled.
 * Without the board, calls outside the Delegate's maps and skills are refused
 * here too, not only left out of what it is offered (shared/delegate-tools).
 */
export async function runDelegateTool(call: DelegateToolCall, ctx: ToolContext): Promise<DelegateToolResult> {
  const refusal = toolRefusal(call, DELEGATE_SCOPE)
  if (refusal) return fail(refusal)
  switch (call.tool) {
    case 'read_note':
      return readNoteTool(call.args, ctx)
    case 'search_notes':
      return searchNotesTool(call.args, ctx)
    case 'check_map':
      return checkMapTool(call.args, ctx)
    case 'propose_branch':
      return proposeBranch(call.args, ctx)
    case 'get_state':
      return getState(call.args, ctx)
    case 'create_task':
      return createTask(call.args, ctx)
    case 'update_task':
      return updateTask(call.args, ctx)
    case 'import_sessions':
      return importSessions(call.args, ctx)
    case 'task_action':
      return taskAction(call.args, ctx)
    case 'update_settings':
      return updateSettings(call.args, ctx)
    case 'manage_project':
      return manageProject(call.args, ctx)
    case 'manage_status':
      return manageStatus(call.args, ctx)
    case 'manage_label':
      return manageLabel(call.args, ctx)
    case 'manage_map':
      return manageMap(call.args, ctx)
    case 'manage_machine':
      return manageMachine(call.args, ctx)
    case 'follow_tasks':
      return followTasks(call.args, ctx)
    case 'run_command':
      return runCommand(call.args)
    case 'show':
      return show(call.args, ctx)
    case 'ask_user':
      return askUser(call.args, ctx)
    case 'show_snippet':
      return showSnippet(call.args, ctx)
    case 'message_delegate':
      return ctx.messageDelegate ? ctx.messageDelegate(call.args, ctx) : fail('Messaging other Delegates isn’t available here.')
  }
}

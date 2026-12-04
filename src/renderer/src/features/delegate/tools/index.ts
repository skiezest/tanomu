import type { DelegateToolCall, DelegateToolResult } from '@shared/bridge'
import { askUser, showSnippet } from './ask'
import { manageLabel, manageStatus } from './board'
import { followTasks } from './follow'
import { fail, type ToolContext } from './lookup'
import { manageMachine } from './machines'
import { manageMap } from './maps'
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
 */
export async function runDelegateTool(call: DelegateToolCall, ctx: ToolContext): Promise<DelegateToolResult> {
  switch (call.tool) {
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

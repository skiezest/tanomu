import type { DelegateToolCall, DelegateToolResult } from '@shared/bridge'
import { useScop } from '@/state/store'
import { updateReply } from '../reply'
import { fail, findTasks, ok, unknownTasks, type ToolContext } from './lookup'
import { updateSettings } from './settings'

/**
 * Follows tasks for updates. A followed task is one on the Delegate's ticket cards, so
 * following puts a card for each under the reply; following everything is the setting.
 */
export function followTasks(args: Extract<DelegateToolCall, { tool: 'follow_tasks' }>['args'], ctx: ToolContext): DelegateToolResult {
  if (args.all) {
    if (useScop.getState().settings.delegateUpdates === 'all') return ok('You already follow every task.')
    updateSettings({ delegateUpdates: 'all' }, ctx)
    return ok('Following every task: Tanomu will wake you when any of them finishes, asks something, waits for an OK or fails.')
  }
  const keys = args.taskKeys ?? []
  if (!keys.length) return fail('Name the tasks to follow, or pass all: true.')
  const found = findTasks(keys)
  if ('missing' in found) return unknownTasks(found.missing)
  const ids = found.found.map((f) => f.task.id)
  updateReply(ctx.turnId, (m) => ({ ...m, taskRefs: [...new Set([...(m.taskRefs ?? []), ...ids])] }))
  const off = useScop.getState().settings.delegateUpdates === 'off'
  const names = found.found.map((f) => f.key).join(', ')
  return ok(off ? `Following ${names}, but updates are switched off in settings; turn them on with scop_update_settings delegateUpdates "mine" if the user wants them.` : `Following ${names}: Tanomu will wake you when they finish, ask something, wait for an OK or fail.`)
}

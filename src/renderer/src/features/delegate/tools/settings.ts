import type { DelegateToolResult } from '@shared/bridge'
import type { SettingsEdit } from '@shared/delegate-tools'
import { useScop } from '@/state/store'
import { askToConfirm, recordChange } from '../changes'
import { ok, type ToolContext } from './lookup'
import { settingsChanges } from './validate'

/** App settings: each real change is a row with its own undo; full autonomy waits for a confirm. */
export function updateSettings(edit: SettingsEdit, ctx: ToolContext): DelegateToolResult {
  const changes = settingsChanges(useScop.getState().settings, edit)
  if (!changes.length) return ok('Nothing to change: the settings already look like that.')

  const applied: string[] = []
  const waiting: string[] = []
  for (const change of changes) {
    const apply = () => {
      useScop.getState().updateSettings(change.patch)
      return () => useScop.getState().updateSettings(change.revert)
    }
    if (change.danger) {
      askToConfirm(ctx.turnId, change.summary, apply)
      waiting.push(change.summary)
    } else {
      recordChange(ctx.turnId, change.summary, apply())
      applied.push(change.summary)
    }
  }
  const parts = [applied.length && `Changed ${applied.join('; ')}.`, waiting.length && `Waiting for the user to confirm in Tanomu: ${waiting.join('; ')}. Do not call this again.`]
  return ok(parts.filter(Boolean).join(' '))
}

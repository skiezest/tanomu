import { BrowserWindow, Notification } from 'electron'
import type { PermissionAnswer } from '@shared/bridge'
import type { PermissionRequest } from '@shared/types'
import type { RunContext } from './relay'

/** Notifications still on screen, by request id, so an answered one can be taken down. */
const shown = new Map<string, Notification>()

/**
 * Brings a permission question to the user when Scop isn't the window they're
 * looking at: a notification with Allow and Deny buttons (macOS shows them under
 * the banner's Options). Clicking it brings Scop forward.
 */
export function notifyPermission(request: PermissionRequest, run: RunContext, answer: (answer: PermissionAnswer) => void): void {
  if (!Notification.isSupported()) return
  if (BrowserWindow.getAllWindows().some((window) => window.isFocused())) return
  const allow = request.options?.find((option) => option.decision === 'allow')?.label ?? 'Allow'
  const notification = new Notification({
    title: `${run.taskKey ?? 'A task'} needs your OK`,
    subtitle: request.risk,
    body: request.summary,
    actions: [
      { type: 'button', text: allow },
      { type: 'button', text: 'Deny' },
    ],
    closeButtonText: 'Later',
  })
  notification.on('action', (_event, index) => answer(index === 0 ? { decision: 'allow' } : { decision: 'deny' }))
  notification.on('click', () => {
    const window = BrowserWindow.getAllWindows()[0]
    if (!window) return
    if (window.isMinimized()) window.restore()
    window.show()
    window.focus()
  })
  notification.on('close', () => shown.delete(request.id))
  shown.set(request.id, notification)
  notification.show()
}

/** The question was answered somewhere else: its notification has nothing left to ask. */
export function withdrawNotification(requestId: string): void {
  shown.get(requestId)?.close()
  shown.delete(requestId)
}

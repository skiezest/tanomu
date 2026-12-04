import { useSyncExternalStore } from 'react'

/** "just now", "4m ago", "3h ago", "2d ago", then a short date. */
export function timeAgo(iso: string | undefined, now = Date.now()): string {
  if (!iso) return ''
  const seconds = Math.max(0, (now - Date.parse(iso)) / 1000)
  if (seconds < 45) return 'just now'
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.round(hours / 24)
  if (days < 7) return `${days}d ago`
  return shortDate(iso)
}

export const shortDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })

export const fullDate = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

/** "42s", "3m 12s", "1h 4m". */
export function formatDuration(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000))
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`
}

export const formatCost = (usd: number) => `$${usd.toFixed(2)}`

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

/* One shared timer per interval, so a long thread doesn't run a timer per timestamp. */
const clocks = new Map<number, { listeners: Set<() => void>; timer?: number }>()

function subscribe(interval: number, listener: () => void) {
  let clock = clocks.get(interval)
  if (!clock) clocks.set(interval, (clock = { listeners: new Set() }))
  const current = clock
  current.listeners.add(listener)
  current.timer ??= window.setInterval(() => current.listeners.forEach((l) => l()), interval)
  return () => {
    current.listeners.delete(listener)
    if (current.listeners.size === 0) {
      window.clearInterval(current.timer)
      current.timer = undefined
    }
  }
}

/** The current time, re-rendering every `interval` ms. */
export function useNow(interval = 30_000): number {
  return useSyncExternalStore(
    (listener) => subscribe(interval, listener),
    () => Math.floor(Date.now() / interval) * interval,
  )
}

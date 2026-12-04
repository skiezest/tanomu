/**
 * Mac windows an agent can drive: the list it picks from, the apps it may never
 * touch, and the scale between its screenshots and the window's points. Pure;
 * see mac-windows.test.ts.
 */

/** A window as the window-control helper reports it. x/y/width/height are global points. */
export interface MacWindow {
  id: number
  pid: number
  app: string
  title: string
  bundleId?: string
  x: number
  y: number
  width: number
  height: number
  onScreen: boolean
}

/** Longest edge of the screenshots an agent sees; its click coordinates are in that image. */
export const AGENT_IMAGE_EDGE = 1440

/**
 * Apps an agent never drives, whatever it’s told: Tanomu itself and other agents
 * (an agent steering its own approvals), terminals (they run anything as the
 * user; agents have their own shell), password stores, and System Settings
 * (where these very permissions are granted).
 */
const OFF_LIMITS: { reason: string; bundleIds: string[]; names: string[] }[] = [
  // Scop is Tanomu's old name: the previous build kept for rollback still answers to it.
  { reason: 'it is Tanomu itself', bundleIds: ['app.tanomu.desktop', 'app.tanomu.desktop.window-control', 'app.scop.desktop', 'app.scop.desktop.window-control', 'com.github.Electron'], names: ['Tanomu', 'Tanomu Window Control', 'Scop', 'Scop Window Control'] },
  { reason: 'it is another AI agent', bundleIds: ['com.anthropic.claudefordesktop', 'com.openai.chat', 'com.openai.codex'], names: ['Claude', 'ChatGPT', 'Codex'] },
  {
    reason: 'terminals run commands as the user; use your own shell instead',
    bundleIds: ['com.apple.Terminal', 'com.googlecode.iterm2', 'dev.warp.Warp-Stable', 'com.mitchellh.ghostty', 'net.kovidgoyal.kitty', 'org.alacritty', 'com.github.wez.wezterm'],
    names: ['Terminal', 'iTerm2', 'Warp', 'Ghostty', 'kitty', 'Alacritty', 'WezTerm'],
  },
  {
    reason: 'it holds passwords',
    bundleIds: ['com.apple.keychainaccess', 'com.apple.Passwords', 'com.1password.1password', 'com.agilebits.onepassword7', 'com.bitwarden.desktop'],
    names: ['Keychain Access', 'Passwords', '1Password', 'Bitwarden'],
  },
  {
    reason: 'it changes system and privacy settings, including these permissions',
    bundleIds: ['com.apple.systempreferences', 'com.apple.SecurityAgent', 'com.apple.loginwindow'],
    names: ['System Settings', 'System Preferences', 'SecurityAgent', 'loginwindow'],
  },
]

/** Why an agent may not drive this window, or undefined when it may. */
export function offLimits(window: Pick<MacWindow, 'app' | 'bundleId'>): string | undefined {
  return OFF_LIMITS.find((group) => (window.bundleId && group.bundleIds.includes(window.bundleId)) || group.names.includes(window.app))?.reason
}

/** The windows worth offering: real ones (not tiny helpers), visible first, then the rest with a title. */
export function listable(windows: readonly MacWindow[]): MacWindow[] {
  return windows
    .filter((w) => w.width >= 160 && w.height >= 100 && (w.onScreen || w.title.trim()))
    .sort((a, b) => Number(b.onScreen) - Number(a.onScreen))
}

/** One line per window, for the agent. */
export function describeWindow(window: MacWindow): string {
  const title = window.title.trim() ? ` “${window.title.trim()}”` : ''
  const blocked = offLimits(window)
  const where = window.onScreen ? '' : ' · not on screen'
  return `${window.id} · ${window.app}${title} · ${Math.round(window.width)}×${Math.round(window.height)}${where}${blocked ? ` · off limits: ${blocked}` : ''}`
}

export type WindowQuery = { window?: number; app?: string; title?: string }

/**
 * Picks the window a query names: by id, or by app and/or title (case-insensitive,
 * part of the name is enough), preferring windows on screen. Throws a message the
 * agent can act on when none or several match.
 */
export function findWindow(windows: readonly MacWindow[], query: WindowQuery): MacWindow {
  if (query.window !== undefined) {
    const byId = windows.find((w) => w.id === query.window)
    if (!byId) throw new Error(`No window ${query.window}. Call scop_mac_windows for the current list.`)
    return byId
  }
  const app = query.app?.trim().toLowerCase()
  const title = query.title?.trim().toLowerCase()
  if (!app && !title) throw new Error('Name the window: its id from scop_mac_windows, or its app and/or title.')
  const matches = listable(windows).filter(
    (w) => (!app || w.app.toLowerCase().includes(app) || w.bundleId?.toLowerCase() === app) && (!title || w.title.toLowerCase().includes(title)),
  )
  if (!matches.length) throw new Error(`No window matches${app ? ` app “${query.app}”` : ''}${title ? ` title “${query.title}”` : ''}. Open it first (for example with \`open -a\`), then call scop_mac_windows.`)
  const visible = matches.filter((w) => w.onScreen)
  const pool = visible.length ? visible : matches
  const exact = pool.filter((w) => (!app || w.app.toLowerCase() === app) && (!title || w.title.toLowerCase() === title))
  if (pool.length === 1) return pool[0]
  if (exact.length === 1) return exact[0]
  throw new Error(`Several windows match; pass one id:\n${pool.map(describeWindow).join('\n')}`)
}

/** Image pixels per window point for the agent's screenshots: the window fits AGENT_IMAGE_EDGE, never enlarged. */
export function agentScale(size: { width: number; height: number }, edge = AGENT_IMAGE_EDGE): number {
  const longest = Math.max(size.width, size.height, 1)
  return Math.min(1, edge / longest)
}

/** A point the agent gave in its screenshot's pixels, in window points. */
export function toWindowPoint(point: { x: number; y: number }, scale: number): { x: number; y: number } {
  return { x: Math.round((point.x / scale) * 10) / 10, y: Math.round((point.y / scale) * 10) / 10 }
}

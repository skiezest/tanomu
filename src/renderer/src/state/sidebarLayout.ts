/** Whether the sidebar is open and how wide, remembered per machine across restarts. */
export interface SidebarLayout {
  open: boolean
  width: number
}

const KEY = 'scop.sidebar'
export const SIDEBAR_MIN = 180
export const SIDEBAR_MAX = 320
const DEFAULT: SidebarLayout = { open: true, width: 212 }

export function parseSidebarLayout(raw: string | null): SidebarLayout {
  if (!raw) return DEFAULT
  try {
    const value = JSON.parse(raw) as Partial<SidebarLayout>
    const width = typeof value.width === 'number' && Number.isFinite(value.width) ? Math.round(value.width) : DEFAULT.width
    return {
      open: typeof value.open === 'boolean' ? value.open : DEFAULT.open,
      width: Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, width)),
    }
  } catch {
    return DEFAULT
  }
}

export function loadSidebarLayout(): SidebarLayout {
  try {
    return parseSidebarLayout(localStorage.getItem(KEY))
  } catch {
    return DEFAULT
  }
}

export function saveSidebarLayout(patch: Partial<SidebarLayout>) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...loadSidebarLayout(), ...patch }))
  } catch {
    // Storage can be unavailable; the layout just won't be remembered.
  }
}

import type { View } from '@/state/store'

/** The top bar's switch: Board and Maps. The Agents view left it for G A, Go › Agents and the palette. */
export type Section = 'board' | 'maps'

/** Which segment a view belongs to: a task or its review is the board's; Agents, Settings and the guide light none. */
export function sectionOf(view: View): Section | undefined {
  switch (view.kind) {
    case 'board':
    case 'task':
    case 'review':
      return 'board'
    case 'maps':
      return 'maps'
    default:
      return undefined
  }
}

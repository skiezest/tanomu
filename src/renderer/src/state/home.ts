import { BOARD_ENABLED, SWITCHES, settingsSectionExists } from '@shared/product'
import type { View } from './store'

/** Where a project opens and where Tanomu falls back to: the board, or the mind maps while the board is off. */
export const homeView = (): View => (BOARD_ENABLED ? { kind: 'board' } : { kind: 'maps' })

/**
 * Views that only exist with the board (shared/product): the board, a task and its review, the agents working on
 * tasks, the getting-started guide (set up with the Delegate around a first task) and the board's settings pages.
 * The Accounts page stays while the Delegate is on: it runs on one of them.
 */
export const needsBoard = (view: View): boolean =>
  view.kind === 'board' ||
  view.kind === 'task' ||
  view.kind === 'review' ||
  view.kind === 'agents' ||
  view.kind === 'guide' ||
  (view.kind === 'settings' && !!view.section && !settingsSectionExists(view.section, { ...SWITCHES, board: false }))

/** The view to show for one asked for: itself, or home when it needs a board that is switched off. */
export const shownView = (view: View): View => (!BOARD_ENABLED && needsBoard(view) ? (view.kind === 'settings' ? { kind: 'settings' } : homeView()) : view)

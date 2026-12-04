import { BOARD_ENABLED } from '@shared/product'
import type { View } from './store'

/** Where a project opens and where Tanomu falls back to: the board, or the mind maps while the board is off. */
export const homeView = (): View => (BOARD_ENABLED ? { kind: 'board' } : { kind: 'maps' })

/** Settings pages that only serve the board and its agents: statuses, and how agents run (models, accounts, connectors, machines). */
export const BOARD_SETTINGS = new Set(['statuses', 'agents', 'accounts', 'integrations', 'devices'])

/**
 * Views that only exist with the board (shared/product): the board, a task and its review, the agents working on
 * tasks, the getting-started guide (set up with the Delegate around a first task) and the board's settings pages.
 */
export const needsBoard = (view: View): boolean =>
  view.kind === 'board' ||
  view.kind === 'task' ||
  view.kind === 'review' ||
  view.kind === 'agents' ||
  view.kind === 'guide' ||
  (view.kind === 'settings' && !!view.section && BOARD_SETTINGS.has(view.section))

/** The view to show for one asked for: itself, or home when it needs a board that is switched off. */
export const shownView = (view: View): View => (!BOARD_ENABLED && needsBoard(view) ? (view.kind === 'settings' ? { kind: 'settings' } : homeView()) : view)

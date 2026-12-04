import { bridge } from '@/bridge'

/**
 * Who owns the workspace. The main window does: it loads and saves it, applies agent
 * events and answers the Delegate's tool calls. The menu bar panel (`?panel`, opened by
 * main/native/delegate-panel.ts) is a second page showing the Delegate, and must never
 * become a second owner, or things would be written twice or over each other. So anything
 * that changes the workspace or drives an agent is an *owned* action: in the main window it
 * simply runs; in the panel, calling it asks the main window to run it.
 */
const params = typeof location === 'undefined' ? new URLSearchParams() : new URLSearchParams(location.search)

/** This page is the menu bar panel: a mirror of the main window, not an owner. */
export const isPanel = params.has('panel')

const actions = new Map<string, (...args: never[]) => unknown>()

/**
 * Marks an action as the owner's to run. The arguments and the result cross between the
 * two pages, so they must be plain data. In the panel a void action returns at once.
 */
export function owned<A extends unknown[], R>(name: string, action: (...args: A) => Promise<R>): (...args: A) => Promise<R>
export function owned<A extends unknown[]>(name: string, action: (...args: A) => void): (...args: A) => void
export function owned<A extends unknown[]>(name: string, action: (...args: A) => unknown): (...args: A) => unknown {
  if (!isPanel) {
    actions.set(name, action as (...args: never[]) => unknown)
    return action
  }
  return (...args: A) => bridge.panel.call(name, args)
}

/** The owner's side: runs an owned action the panel asked for. Only names registered with `owned` can be run. */
export async function runOwned(name: string, args: unknown[]): Promise<unknown> {
  const action = actions.get(name)
  if (!action) throw new Error(`The panel asked for "${name}", which isn't an owned action.`)
  return (action as (...args: unknown[]) => unknown)(...args)
}

import { ipcMain, webContents, type IpcMainInvokeEvent, type WebContents } from 'electron'
import { channel, type AreaHandlers, type InvokableArea } from './ipc-contract'

type Handler = (...args: unknown[]) => Promise<unknown>

/**
 * The pages allowed to call the bridge: Scop's own window, top frame only. The bridge can
 * read and write files and start agents, so nothing else (a Stage page, an iframe a bug
 * let in) may reach it even if it found a way to IPC.
 */
const trusted = new Map<number, 'all' | ReadonlySet<string>>()

/**
 * Lets a page call the bridge: all of it (the main window), or only the channels in `only`
 * (the menu bar panel, which may attach files and read links but never write the workspace).
 */
export function trustBridgeCaller(contents: WebContents, only?: readonly string[]): void {
  trusted.set(contents.id, only ? new Set(only) : 'all')
  contents.once('destroyed', () => trusted.delete(contents.id))
}

function fromScop(event: IpcMainInvokeEvent, channelName: string): boolean {
  const allowed = trusted.get(event.sender.id)
  return !!allowed && (allowed === 'all' || allowed.has(channelName)) && event.senderFrame?.parent === null
}

/** Registers every method of a bridge area as an IPC handler ("area:method"). */
export function handleArea<A extends InvokableArea>(area: A, handlers: AreaHandlers<A>): void {
  for (const [method, handler] of Object.entries(handlers) as [string, Handler][]) {
    const name = channel(area, method)
    ipcMain.handle(name, (event, ...args: unknown[]) => {
      if (!fromScop(event, name)) throw new Error('Not allowed.')
      return handler(...args)
    })
  }
}

/** Sends a message to every page with the whole bridge. The menu bar panel and the demo hear nothing: what they show comes from elsewhere. */
export function broadcast(channelName: string, payload: unknown): void {
  for (const [id, allowed] of trusted) if (allowed === 'all') webContents.fromId(id)?.send(channelName, payload)
}

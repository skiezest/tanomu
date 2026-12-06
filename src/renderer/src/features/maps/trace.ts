import type { ID } from '@shared/types'

/**
 * What the Delegate does to a map's notes as it happens, for the graph to show: the notes it reads
 * light one after another, and the notes it adds or changes grow in and stay lit for a moment while
 * the rest of the map steps back (graph/engine.ts `signal`). The Delegate's tools report here
 * (features/delegate/tools); the graph of that map listens while it's on screen. Nothing is kept:
 * a graph that isn't showing simply misses it.
 */

/** `read`: the Delegate read or found these notes. `new`: it added or changed them. */
export type TraceKind = 'read' | 'new'

export interface TraceEvent {
  mapId: ID
  kind: TraceKind
  /** Note paths in the map. */
  paths: string[]
  /** Their titles, for VoiceOver ("The Delegate added Accessibility"). */
  titles: string[]
}

type Listener = (event: TraceEvent) => void

const listeners = new Set<Listener>()

export function traceNotes(mapId: ID, kind: TraceKind, notes: { path: string; title: string }[]) {
  if (!notes.length) return
  const event: TraceEvent = { mapId, kind, paths: notes.map((n) => n.path), titles: notes.map((n) => n.title) }
  for (const listener of listeners) listener(event)
}

/** Listens to every map's trace; returns the way to stop. */
export function onTrace(listener: Listener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** What VoiceOver says about an event: "The Delegate added Accessibility and Localization". */
export function describeTrace(event: Pick<TraceEvent, 'kind' | 'titles'>): string {
  const names = event.titles.length > 3 ? `${event.titles.slice(0, 3).join(', ')} and ${event.titles.length - 3} more` : listed(event.titles)
  return `The Delegate ${event.kind === 'read' ? 'read' : 'changed'} ${names}`
}

function listed(items: string[]): string {
  return items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items.at(-1)}` : (items[0] ?? '')
}

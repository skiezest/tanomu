/** Notes that arrive together grow one after another, this far apart: a branch grows one link at a time. */
export const STAGGER_MS = 140
/** However many arrive together (a filter turned off), they've all started growing within this long. */
const MAX_SPREAD_MS = 1000

interface Shape {
  id: string
  proposed?: boolean
}

/**
 * How the graph's new data relates to what it showed: `swap` when most of it is new and most of the old
 * is gone (another map, another note's neighbourhood), which is a new picture, so nothing grows in or
 * shrinks away. Otherwise what arrived (new notes, and proposed ones now written) grows in turn,
 * `stagger` apart, the gap shrinking so a big arrival still takes about a second.
 */
export function arrivals(previous: ReadonlyMap<string, Shape>, next: readonly Shape[]): { swap: boolean; stagger: number } {
  let kept = 0
  let arriving = 0
  for (const note of next) {
    const old = previous.get(note.id)
    if (old) kept++
    if (!old || (old.proposed && !note.proposed)) arriving++
  }
  const swap = previous.size > 0 && kept * 2 < previous.size && kept * 2 < next.length
  return { swap, stagger: Math.min(STAGGER_MS, MAX_SPREAD_MS / Math.max(1, arriving - 1)) }
}

interface Labelled {
  id: string
  label: string
  ghost?: boolean
}

/**
 * Notes that only changed what they are: a note whose file went (undone, deleted) while a link to it is
 * still there comes back as an unresolved link under another id, and the other way round when the file
 * is written. Same name, one a ghost and the other not: it's the same dot, so it changes in place rather
 * than shrinking away while its twin grows in. New id → old id.
 */
export function twins(previous: readonly Labelled[], next: readonly Labelled[]): Map<string, string> {
  const nextIds = new Set(next.map((n) => n.id))
  const previousIds = new Set(previous.map((n) => n.id))
  const gone = new Map<string, Labelled>()
  for (const note of previous) if (!nextIds.has(note.id)) gone.set(note.label.toLowerCase(), note)
  const pairs = new Map<string, string>()
  for (const note of next) {
    if (previousIds.has(note.id)) continue
    const key = note.label.toLowerCase()
    const twin = gone.get(key)
    if (!twin || !!twin.ghost === !!note.ghost) continue
    pairs.set(note.id, twin.id)
    gone.delete(key)
  }
  return pairs
}

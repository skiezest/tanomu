import { useMemo, useSyncExternalStore } from 'react'
import type { MapFile, MindMap } from '@shared/types'
import { buildMapGraph, createLinkIndex, type MapGraph } from './links'
import type { GraphJob } from './graph.worker'

/**
 * One graph per file list, shared by every view that draws or counts it.
 * Small maps build on the spot. Big ones build in a worker so the window never
 * freezes; until the first build lands they show their files without links,
 * and while a rebuild runs they keep showing the last graph.
 */

type Kind = MindMap['kind']

/** Above this many files a graph builds in the background. */
const BACKGROUND_FROM = 300

const built = new WeakMap<MapFile[], Partial<Record<Kind, MapGraph>>>()
/** The last finished graph per caller key (usually a map id), shown while a newer one builds. */
const latest = new Map<string, MapGraph>()
const unlinked = new WeakMap<MapFile[], MapGraph>()

let version = 0
const listeners = new Set<() => void>()
const changed = () => {
  version++
  for (const listener of listeners) listener()
}
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/* ───────── Worker ───────── */

interface Pending {
  files: MapFile[]
  kind: Kind
}
/** Per key: the job running now, and the newest files waiting behind it (older waiting ones are dropped). */
const running = new Map<string, Pending>()
const waiting = new Map<string, Pending>()
const jobs = new Map<number, { key: string } & Pending>()
let nextId = 1
let worker: Worker | undefined | null

function getWorker(): Worker | null {
  if (worker !== undefined) return worker
  try {
    worker = new Worker(new URL('./graph.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (event: MessageEvent<{ id: number } & Omit<MapGraph, 'index'>>) => {
      const job = jobs.get(event.data.id)
      if (!job) return
      jobs.delete(event.data.id)
      const { id: _id, ...graph } = event.data
      finish(job.key, job, { ...graph, index: createLinkIndex(job.files) })
    }
  } catch {
    worker = null
  }
  return worker
}

function finish(key: string, job: Pending, graph: MapGraph) {
  store(job.files, job.kind, graph)
  latest.set(key, graph)
  running.delete(key)
  const next = waiting.get(key)
  waiting.delete(key)
  if (next && !built.get(next.files)?.[next.kind]) start(key, next)
  changed()
}

function start(key: string, job: Pending) {
  running.set(key, job)
  const target = getWorker()
  if (!target) {
    // No worker (tests, odd environments): still don't block the click that asked for it.
    window.setTimeout(() => finish(key, job, buildMapGraph(job.files, job.kind)), 0)
    return
  }
  const id = nextId++
  jobs.set(id, { key, ...job })
  target.postMessage({ id, files: job.files, kind: job.kind } satisfies GraphJob)
}

function request(key: string, files: MapFile[], kind: Kind) {
  const now = running.get(key)
  if (now?.files === files && now.kind === kind) return
  if (now) waiting.set(key, { files, kind })
  else start(key, { files, kind })
}

/* ───────── Reading ───────── */

function store(files: MapFile[], kind: Kind, graph: MapGraph) {
  built.set(files, { ...built.get(files), [kind]: graph })
}

function placeholder(files: MapFile[]): MapGraph {
  let graph = unlinked.get(files)
  if (!graph) {
    graph = { ghosts: new Map(), edges: [], backlinks: new Map(), mentions: new Map(), index: createLinkIndex(files) }
    unlinked.set(files, graph)
  }
  return graph
}

/** The graph for these files now: built, the last one for `key` while a rebuild runs, or files without links. */
export function mapGraph(key: string, files: MapFile[], kind: Kind): MapGraph {
  const done = built.get(files)?.[kind]
  if (done) return done
  if (files.length < BACKGROUND_FROM) {
    const graph = buildMapGraph(files, kind)
    store(files, kind, graph)
    latest.set(key, graph)
    return graph
  }
  request(key, files, kind)
  const previous = latest.get(key)
  // Keep the last graph's links but resolve against the current files, so renames and new notes still open.
  return previous ? { ...previous, index: createLinkIndex(files) } : placeholder(files)
}

/** Re-renders when a background graph lands. */
export function useGraphVersion(): number {
  return useSyncExternalStore(subscribe, () => version)
}

export function useMapGraph(key: string, files: MapFile[], kind: Kind): MapGraph {
  const ready = useGraphVersion()
  return useMemo(() => mapGraph(key, files, kind), [key, files, kind, ready])
}

import { useCallback, useEffect, useMemo } from 'react'
import { create } from 'zustand'
import { useShallow } from 'zustand/react/shallow'
import type { ID, MapFile, MindMap } from '@shared/types'
import { bridge } from '@/bridge'
import { useScop } from '@/state/store'
import { toast } from '@/ds'

/**
 * Files of a mind map, wherever they live.
 *
 * - Maps without a rootPath keep their files in the workspace (store.mapFiles).
 * - Maps with a rootPath (codebase skills, vaults on disk) go through the bridge.
 *   Their files are cached here, edits apply locally at once and reach the disk
 *   after a short debounce, so typing never waits on IPC.
 */

export type LoadStatus = 'idle' | 'loading' | 'ready' | 'error'

export interface MapFilesApi {
  files: MapFile[]
  status: LoadStatus
  error?: string
  /** True when files live on disk (rootPath), so Rescan / reveal make sense. */
  onDisk: boolean
  /** Saves content. Disk writes are debounced. */
  write(path: string, content: string): void
  create(path: string, content: string): Promise<void>
  remove(path: string): Promise<void>
  rename(from: string, to: string): Promise<void>
  /** Re-reads the files from disk (rescans a codebase for skills). */
  reload(): Promise<void>
}

const SAVE_DELAY = 400

interface DiskEntry {
  files: MapFile[]
  status: LoadStatus
  error?: string
}

const useDisk = create<{ entries: Record<ID, DiskEntry> }>(() => ({ entries: {} }))
const EMPTY: MapFile[] = []

const blankEntry: DiskEntry = { files: [], status: 'idle' }

const setEntry = (mapId: ID, patch: Partial<DiskEntry>) =>
  useDisk.setState((s) => ({
    entries: { ...s.entries, [mapId]: { ...(s.entries[mapId] ?? blankEntry), ...patch } },
  }))

const setDiskFiles = (mapId: ID, fn: (files: MapFile[]) => MapFile[]) =>
  setEntry(mapId, { files: fn(useDisk.getState().entries[mapId]?.files ?? EMPTY) })

/* ───────── Debounced disk writes ───────── */

const pending = new Map<string, { timer: number; run: () => Promise<void> }>()

function schedule(key: string, run: () => Promise<void>) {
  const existing = pending.get(key)
  if (existing) window.clearTimeout(existing.timer)
  const timer = window.setTimeout(() => {
    pending.delete(key)
    run().catch(reportError)
  }, SAVE_DELAY)
  pending.set(key, { timer, run })
}

/** Writes everything still waiting on its debounce, for one map or all. */
export async function flushWrites(rootPath?: string) {
  const jobs = [...pending].filter(([key]) => !rootPath || key.startsWith(`${rootPath}\0`))
  for (const [key, job] of jobs) {
    window.clearTimeout(job.timer)
    pending.delete(key)
  }
  await Promise.all(jobs.map(([, job]) => job.run().catch(reportError)))
}

if (typeof window !== 'undefined') window.addEventListener('beforeunload', () => void flushWrites())

function reportError(error: unknown) {
  toast({ title: 'Couldn’t save to disk', body: error instanceof Error ? error.message : String(error) })
}

/* ───────── Loading ───────── */

const inflight = new Map<ID, Promise<void>>()

async function loadDisk(map: MindMap, force = false): Promise<void> {
  const root = map.rootPath
  if (!root) return
  const entry = useDisk.getState().entries[map.id]
  if (!force && entry && entry.status !== 'idle') return
  if (inflight.has(map.id)) return inflight.get(map.id)

  const job = (async () => {
    setEntry(map.id, { status: entry?.files.length ? 'ready' : 'loading', error: undefined })
    try {
      await flushWrites(root)
      const files = map.kind === 'skills' ? await bridge.maps.scanSkills(root) : await bridge.maps.list(root)
      setEntry(map.id, { files: sortFiles(files), status: 'ready' })
    } catch (error) {
      setEntry(map.id, { status: 'error', error: error instanceof Error ? error.message : String(error) })
    } finally {
      inflight.delete(map.id)
    }
  })()
  inflight.set(map.id, job)
  return job
}

const sortFiles = (files: MapFile[]) => [...files].sort((a, b) => a.path.localeCompare(b.path))
const stamp = () => new Date().toISOString()

/**
 * A map's files as they are now, for code outside the map's views (the Delegate's tools): edits still waiting are
 * saved first, then a map on disk is read again, which also refreshes it where it is open.
 */
export async function readMapFiles(map: MindMap): Promise<MapFile[]> {
  if (!map.rootPath) return useScop.getState().mapFiles[map.id] ?? EMPTY
  await loadDisk(map, true)
  const entry = useDisk.getState().entries[map.id]
  if (entry?.status === 'error') throw new Error(entry.error ?? `Couldn’t read ${map.name}.`)
  return entry?.files ?? EMPTY
}

/** Seeds a disk-backed map with files already read (e.g. the scan shown before adding a skills map). */
export function primeDiskFiles(mapId: ID, files: MapFile[]) {
  setEntry(mapId, { files: sortFiles(files), status: 'ready' })
}

/* ───────── Hooks ───────── */

export function useMapFiles(map: MindMap | undefined): MapFilesApi {
  const mapId = map?.id
  const root = map?.rootPath
  const onDisk = !!root

  const storeFiles = useScop((s) => (mapId ? s.mapFiles[mapId] : undefined)) ?? EMPTY
  const disk = useDisk((s) => (mapId ? s.entries[mapId] : undefined))

  useEffect(() => {
    if (map && onDisk) void loadDisk(map)
  }, [map, onDisk])

  const files = onDisk ? (disk?.files ?? EMPTY) : storeFiles

  /** Applies a change to the local copy: the store, or the disk cache. */
  const update = useCallback(
    (fn: (files: MapFile[]) => MapFile[]) => {
      if (!mapId) return
      if (onDisk) setDiskFiles(mapId, fn)
      else useScop.getState().setMapFiles(mapId, fn(useScop.getState().mapFiles[mapId] ?? EMPTY))
    },
    [mapId, onDisk],
  )

  const write = useCallback(
    (path: string, content: string) => {
      update((list) => list.map((f) => (f.path === path ? { ...f, content, updatedAt: stamp() } : f)))
      if (root) schedule(`${root}\0${path}`, () => bridge.maps.write(root, path, content))
    },
    [update, root],
  )

  const createFile = useCallback(
    async (path: string, content: string) => {
      update((list) => sortFiles([...list.filter((f) => f.path !== path), { path, content, updatedAt: stamp() }]))
      if (root) await bridge.maps.write(root, path, content).catch(reportError)
    },
    [update, root],
  )

  const remove = useCallback(
    async (path: string) => {
      update((list) => list.filter((f) => f.path !== path))
      if (!root) return
      const job = pending.get(`${root}\0${path}`)
      if (job) {
        window.clearTimeout(job.timer)
        pending.delete(`${root}\0${path}`)
      }
      await bridge.maps.remove(root, path).catch(reportError)
    },
    [update, root],
  )

  const rename = useCallback(
    async (from: string, to: string) => {
      if (from === to) return
      update((list) => sortFiles(list.map((f) => (f.path === from ? { ...f, path: to } : f))))
      if (!root) return
      await flushWrites(root)
      await bridge.maps.rename(root, from, to).catch(reportError)
    },
    [update, root],
  )

  const reload = useCallback(async () => {
    if (map && onDisk) await loadDisk(map, true)
  }, [map, onDisk])

  return useMemo(
    () => ({
      files,
      status: onDisk ? (disk?.status ?? 'loading') : 'ready',
      error: disk?.error,
      onDisk,
      write,
      create: createFile,
      remove,
      rename,
      reload,
    }),
    [files, onDisk, disk?.status, disk?.error, write, createFile, remove, rename, reload],
  )
}

/** Files of every map in a project, for the project-wide graph and task context. */
export function useProjectFiles(maps: MindMap[]): Record<ID, MapFile[]> {
  const ids = maps.map((m) => m.id)
  const storeFiles = useScop(useShallow((s) => ids.map((id) => s.mapFiles[id])))
  const diskFiles = useDisk(useShallow((s) => ids.map((id) => s.entries[id]?.files)))

  useEffect(() => {
    for (const map of maps) if (map.rootPath) void loadDisk(map)
  }, [maps])

  return useMemo(() => {
    const result: Record<ID, MapFile[]> = {}
    maps.forEach((map, i) => {
      result[map.id] = (map.rootPath ? diskFiles[i] : storeFiles[i]) ?? EMPTY
    })
    return result
  }, [maps, storeFiles, diskFiles])
}

/* ───────── One note, outside the editor ───────── */

const upsert = (list: MapFile[], path: string, content: string) =>
  sortFiles([...list.filter((f) => f.path !== path), { ...list.find((f) => f.path === path), path, content, updatedAt: stamp() }])

/** A note as it is now, re-read from disk for disk-backed maps; undefined when it doesn't exist. */
export async function readNote(map: MindMap, path: string): Promise<string | undefined> {
  if (!map.rootPath) return useScop.getState().mapFiles[map.id]?.find((f) => f.path === path)?.content
  await loadDisk(map, true)
  return useDisk.getState().entries[map.id]?.files.find((f) => f.path === path)?.content
}

/** Writes a note (creating it if needed): through the bridge for disk maps, into the workspace otherwise. */
export async function writeNote(map: MindMap, path: string, content: string): Promise<void> {
  if (!map.rootPath) {
    useScop.getState().setMapFiles(map.id, upsert(useScop.getState().mapFiles[map.id] ?? EMPTY, path, content))
    return
  }
  // An edit of the same note still waiting to be saved would land after this one and undo it.
  await flushWrites(map.rootPath)
  await bridge.maps.write(map.rootPath, path, content)
  setDiskFiles(map.id, (list) => upsert(list, path, content))
}

/** Deletes a note: from disk for disk-backed maps, from the workspace otherwise. */
export async function removeNote(map: MindMap, path: string): Promise<void> {
  if (!map.rootPath) {
    useScop.getState().setMapFiles(map.id, (useScop.getState().mapFiles[map.id] ?? EMPTY).filter((f) => f.path !== path))
    return
  }
  await flushWrites(map.rootPath)
  await bridge.maps.remove(map.rootPath, path)
  setDiskFiles(map.id, (list) => list.filter((f) => f.path !== path))
}

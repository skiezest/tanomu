import { useCallback, useEffect, useMemo, useRef } from 'react'
import type { MapModel } from '../useMapModel'
import { usePreference } from '../usePreference'

export interface NoteTabs {
  /** Open notes, in tab order. */
  tabs: string[]
  close(path: string): void
}

/**
 * Obsidian-style tabs over the map's navigation: every note you open gets a
 * tab, closing the active tab opens its neighbour. Remembered per map.
 */
export function useNoteTabs(model: MapModel, path: string | undefined): NoteTabs {
  const { map, files, status, open } = model
  const [stored, setStored] = usePreference<string[]>(`tabs.${map.id}`, [])
  const exists = useMemo(() => new Set(files.map((f) => f.path)), [files])
  const previous = useRef(path)

  useEffect(() => {
    if (!path || status !== 'ready' || !exists.has(path)) return
    setStored((tabs) => {
      if (tabs.includes(path)) return tabs
      // A tab whose note is gone was just renamed (or deleted): the new note takes its place.
      const stale = tabs.findIndex((tab) => !exists.has(tab))
      if (stale >= 0) return tabs.map((tab, i) => (i === stale ? path : tab))
      const after = tabs.indexOf(previous.current ?? '')
      return after < 0 ? [...tabs, path] : [...tabs.slice(0, after + 1), path, ...tabs.slice(after + 1)]
    })
    previous.current = path
  }, [path, status, exists, setStored])

  const tabs = useMemo(() => (status === 'ready' ? stored.filter((tab) => exists.has(tab)) : stored), [stored, exists, status])

  const close = useCallback(
    (target: string) => {
      const index = tabs.indexOf(target)
      const rest = tabs.filter((tab) => tab !== target)
      setStored(rest)
      if (target !== path) return
      const next = rest[Math.min(index, rest.length - 1)]
      previous.current = next
      if (next) open(next)
      else model.close()
    },
    [tabs, path, setStored, open, model],
  )

  return { tabs, close }
}

import { useEffect, useState } from 'react'

/** A small per-viewer UI preference, remembered across sessions when storage allows. */
export function usePreference<T>(name: string, fallback: T) {
  const key = `scop.maps.${name}`
  const [value, setValue] = useState<T>(() => {
    try {
      const stored = localStorage.getItem(key)
      return stored === null ? fallback : (JSON.parse(stored) as T)
    } catch {
      return fallback
    }
  })
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(value))
    } catch {
      // Storage can be unavailable; the preference just won't persist.
    }
  }, [key, value])
  return [value, setValue] as const
}

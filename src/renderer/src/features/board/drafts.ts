import { useCallback, useRef, useState, type Dispatch, type SetStateAction } from 'react'

/**
 * Replies being written, kept outside their boxes by key, so going elsewhere (Back, the
 * sidebar, another task) and coming back finds the text where you left it. In memory
 * only: a draft lasts until it is sent, emptied or forgotten, or Scop quits.
 */
const kept = new Map<string, unknown>()

const blank = (value: unknown) => value === '' || (Array.isArray(value) && value.length === 0)

/** Keeps a draft under `key`; an empty one (no text, no files) is dropped. */
export function keepDraft(key: string, value: unknown): void {
  if (blank(value)) kept.delete(key)
  else kept.set(key, value)
}

/** The draft kept under `key`, if any. */
export function keptDraft<T>(key: string): T | undefined {
  return kept.get(key) as T | undefined
}

/** useState whose value outlives the component, under `key`, until it is emptied. */
export function useDraftState<T>(key: string, empty: T): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() => keptDraft<T>(key) ?? empty)
  const latest = useRef(value)
  // Kept as it's set, not after a render: sending empties the box and closes it in the same breath.
  const set = useCallback(
    (next: SetStateAction<T>) => {
      const value = typeof next === 'function' ? (next as (current: T) => T)(latest.current) : next
      latest.current = value
      keepDraft(key, value)
      setValue(value)
    },
    [key],
  )
  return [value, set]
}

/** Throws a draft away, for a box closed with Esc. */
export function forgetDraft(key: string): void {
  kept.delete(key)
}

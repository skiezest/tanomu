import { useEffect, useState } from 'react'

const KEY = 'scop.delegate.inboxCollapsed'

/** Whether "Waiting on you" is folded to its header, as storage holds it. */
export function readInboxCollapsed(storage: Pick<Storage, 'getItem'> | undefined): boolean {
  try {
    return storage?.getItem(KEY) === 'true'
  } catch {
    return false
  }
}

/** Folded or open, remembered across sessions when storage allows. */
export function useInboxCollapsed() {
  const [collapsed, setCollapsed] = useState(() => readInboxCollapsed(globalThis.localStorage))
  useEffect(() => {
    try {
      localStorage.setItem(KEY, String(collapsed))
    } catch {
      // Storage can be unavailable; the list just opens again next time.
    }
  }, [collapsed])
  return [collapsed, setCollapsed] as const
}
